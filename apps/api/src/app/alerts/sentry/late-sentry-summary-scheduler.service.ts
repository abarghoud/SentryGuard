import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

import { CaughtError } from '../../../common/utils/caught-error';
import { SENTRY_LATE_SUMMARY_FLUSH_INTERVAL_MS } from '../../../config/late-sentry-summary.config';
import { NotificationQueueService } from '../../notifications/notification-queue.service';
import { LateSentryBacklog } from './late-sentry-backlog.service';
import { LateSentrySummaryNotifier } from './late-sentry-summary-notifier.service';
import { LateSentrySummary } from './late-sentry-summary.types';

@Injectable()
export class LateSentrySummaryScheduler {
  private readonly logger = new Logger(LateSentrySummaryScheduler.name);

  constructor(
    private readonly lateSentryBacklog: LateSentryBacklog,
    private readonly lateSentrySummaryNotifier: LateSentrySummaryNotifier,
    private readonly notificationQueueService: NotificationQueueService
  ) {}

  @Interval(SENTRY_LATE_SUMMARY_FLUSH_INTERVAL_MS)
  public async sendDueSummaries(): Promise<void> {
    if (!this.notificationQueueService.isAcceptingJobs()) {
      return;
    }

    const summaries = await this.claimDueSummaries();
    await Promise.all(summaries.map((summary) => this.sendSummary(summary)));
  }

  private async claimDueSummaries(): Promise<LateSentrySummary[]> {
    try {
      return await this.lateSentryBacklog.claimDueSummaries();
    } catch (error) {
      this.logger.error(`[SENTRY_LATE_SUMMARY_ERROR] Could not claim the due late Sentry summaries: ${new CaughtError(error).describe()}`);
      return [];
    }
  }

  private async sendSummary(summary: LateSentrySummary): Promise<void> {
    try {
      await this.notifyAndSettle(summary);
    } catch (error) {
      this.logger.error(
        `[SENTRY_LATE_SUMMARY_ERROR] VIN ${summary.vin}: summary of ${summary.detectionCount} late detections postponed until its claim expires: ${new CaughtError(error).describe()}`
      );
    }
  }

  private async notifyAndSettle(summary: LateSentrySummary): Promise<void> {
    const { isNotified } = await this.lateSentrySummaryNotifier.notify(summary);

    if (isNotified) {
      await this.lateSentryBacklog.completeSummary(summary);
      return;
    }

    this.logger.warn(`[SENTRY_LATE_SUMMARY] VIN ${summary.vin}: summary not queued, its ${summary.detectionCount} detections are kept for the next run`);
    await this.lateSentryBacklog.releaseSummary(summary);
  }
}
