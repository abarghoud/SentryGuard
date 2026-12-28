import { Inject, Injectable, Logger } from '@nestjs/common';

import { KafkaLogContextService } from '../../../common/services/kafka-log-context.service';
import { CaughtError } from '../../../common/utils/caught-error';
import { resolveVehicleLabel } from '../../../common/utils/vehicle-label.util';
import { AlertEventSeverity, AlertEventType } from '../../../entities/alert-event.entity';
import { NotificationQueueService } from '../../notifications/notification-queue.service';
import { NotificationJobContext } from '../../notifications/notification-queue.types';
import { NotificationsService } from '../../notifications/notifications.service';
import { PushDeliveryResult } from '../../notifications/notifications.types';
import { TelegramService } from '../../telegram/telegram.service';
import { TelegramDeliveryResult } from '../../telegram/telegram.types';
import { UserLanguageService } from '../../user/user-language.service';
import { AlertsService } from '../alerts.service';
import { AlertSuppressionReason } from '../enums/alert-suppression-reason.enum';
import type { VehicleOwnerRepositoryRequirements } from '../interfaces/vehicle-owner-repository.requirements';
import { vehicleOwnerRepositoryRequirementsSymbol } from '../interfaces/vehicle-owner-repository.requirements';
import { VehicleOwner } from '../interfaces/vehicle-owner.types';
import { LateSentrySummary } from './late-sentry-summary.types';

type ChannelOutcome = PromiseSettledResult<PushDeliveryResult | TelegramDeliveryResult>;

interface LateSentrySummaryNotice {
  owner: VehicleOwner;
  summary: LateSentrySummary;
  userLanguage: 'en' | 'fr';
}

@Injectable()
export class LateSentrySummaryNotifier {
  private readonly logger = new Logger(LateSentrySummaryNotifier.name);

  constructor(
    @Inject(vehicleOwnerRepositoryRequirementsSymbol)
    private readonly vehicleOwnerRepository: VehicleOwnerRepositoryRequirements,
    private readonly userLanguageService: UserLanguageService,
    private readonly notificationsService: NotificationsService,
    private readonly telegramService: TelegramService,
    private readonly alertsService: AlertsService,
    private readonly notificationQueueService: NotificationQueueService,
    private readonly kafkaLogContextService: KafkaLogContextService
  ) {}

  public async notify(summary: LateSentrySummary): Promise<{ isNotified: boolean }> {
    const notices = await this.buildNotices(summary);
    if (!this.notificationQueueService.hasRoomFor(notices.length)) {
      return { isNotified: false };
    }

    await Promise.all(notices.map((notice) => this.queueNotice(notice)));
    return { isNotified: true };
  }

  private async buildNotices(summary: LateSentrySummary): Promise<LateSentrySummaryNotice[]> {
    const owners = await this.vehicleOwnerRepository.findOwnersByVin(summary.vin);
    return await Promise.all(owners.map(async (owner) => ({ owner, summary, userLanguage: await this.userLanguageService.getUserLanguage(owner.userId) })));
  }

  private queueNotice(notice: LateSentrySummaryNotice): Promise<void> {
    return new Promise((resolve) => {
      const isQueued = this.notificationQueueService.enqueue(() => this.runNotice(notice, resolve), this.buildJobContext(notice));

      if (!isQueued) {
        this.logger.warn(`[SENTRY_LATE_SUMMARY_ERROR] user ${notice.owner.userId} VIN ${notice.summary.vin}: notice refused by the notification queue`);
        resolve();
      }
    });
  }

  private async runNotice(notice: LateSentrySummaryNotice, onDone: () => void): Promise<void> {
    try {
      await this.kafkaLogContextService.runWithContext({ correlationId: this.buildCorrelationId(notice), vin: notice.summary.vin }, () => this.notifyOwner(notice));
    } catch (error) {
      this.logger.warn(`[SENTRY_LATE_SUMMARY_ERROR] user ${notice.owner.userId} VIN ${notice.summary.vin}: notice failed while sending: ${new CaughtError(error).describe()}`);
    } finally {
      onDone();
    }
  }

  private buildJobContext(notice: LateSentrySummaryNotice): NotificationJobContext {
    return { correlationId: this.buildCorrelationId(notice), label: `late_sentry_summary:${notice.owner.userId}`, vin: notice.summary.vin };
  }

  private buildCorrelationId(notice: LateSentrySummaryNotice): string {
    return `late-sentry-summary-${notice.summary.vin}`;
  }

  private async notifyOwner(notice: LateSentrySummaryNotice): Promise<void> {
    const [push, telegram] = await Promise.allSettled([this.sendPush(notice), this.sendTelegram(notice)]);

    this.logOutcome(notice, { push, telegram });
    await this.recordHistory(notice);
  }

  private async sendPush({ owner, summary, userLanguage }: LateSentrySummaryNotice): Promise<PushDeliveryResult> {
    return await this.notificationsService.sendLateSentrySummaryPush({
      summary,
      userId: owner.userId,
      userLanguage,
      vehicleName: resolveVehicleLabel(owner.displayName, summary.vin),
    });
  }

  private async sendTelegram({ owner, summary, userLanguage }: LateSentrySummaryNotice): Promise<TelegramDeliveryResult> {
    if (!(await this.notificationsService.shouldSendTelegram(owner.userId, AlertEventSeverity.Warning))) {
      return { isDelivered: false };
    }

    return await this.telegramService.sendLateSentrySummary(owner.userId, summary, userLanguage, owner.displayName);
  }

  private async recordHistory({ owner, summary }: LateSentrySummaryNotice): Promise<void> {
    try {
      await this.recordSummary(owner, summary.vin);
    } catch (error) {
      this.logger.warn(`[SENTRY_LATE_SUMMARY_ERROR] user ${owner.userId} VIN ${summary.vin}: summary missing from the alert history: ${new CaughtError(error).describe()}`);
    }
  }

  private async recordSummary(owner: VehicleOwner, vin: string): Promise<void> {
    const { displayName, userId } = owner;
    const isMuted = await this.notificationsService.isMuted(userId);

    if (isMuted) {
      await this.alertsService.recordSuppressed(userId, vin, AlertEventType.Sentry, AlertEventSeverity.Warning, AlertSuppressionReason.Muted, displayName);
      return;
    }

    await this.alertsService.recordAlreadyNotified(userId, vin, AlertEventType.Sentry, AlertEventSeverity.Warning, displayName);
  }

  private logOutcome({ owner, summary }: LateSentrySummaryNotice, outcomes: Record<string, ChannelOutcome>): void {
    const channels = Object.entries(outcomes).map(([channel, outcome]) => `${channel}:${this.describeOutcome(outcome)}`).join(', ');
    const line = `[SENTRY_LATE_SUMMARY] user ${owner.userId} VIN ${summary.vin} detections=${summary.detectionCount} channels={${channels}}`;

    if (Object.values(outcomes).some((outcome) => outcome.status === 'rejected')) {
      this.logger.warn(line);
    } else {
      this.logger.log(line);
    }
  }

  private describeOutcome(outcome: ChannelOutcome): string {
    if (outcome.status === 'rejected') {
      return `failed(${new CaughtError(outcome.reason).describe()})`;
    }

    return outcome.value.isDelivered ? 'ok' : 'none';
  }
}
