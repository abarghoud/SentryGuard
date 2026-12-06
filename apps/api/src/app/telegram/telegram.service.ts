import { Injectable, Logger } from '@nestjs/common';
import { TelegramMuteService } from './telegram-mute.service';
import { TelegramContextService } from './telegram-context.service';
import { TelegramBotUpdateService } from './telegram-bot-update.service';
import { CounterMeasure } from '../alerts/enums/counter-measure.enum';
import { LateSentrySummary } from '../alerts/sentry/late-sentry-summary.types';
import { TelegramMessageSender } from './telegram-message-sender.service';
import { TelegramSendAttempt } from './telegram-send-attempt.enum';
import { TelegramSendFailurePolicy } from './telegram-send-failure-policy.service';
import { telegramMessageKinds } from './telegram-message-kind.config';
import { TelegramAlertInfo, TelegramDeliveryResult, TelegramKeyboard, TelegramMessageKind } from './telegram.types';
import {
  formatBreakInAlertMessage,
  formatCounterMeasureMessage,
  formatLateSentrySummaryMessage,
  formatPanicAlertMessage,
  formatSentryAlertMessage,
} from './telegram-alert-message.util';

interface TelegramAlertRequest {
  keyboard?: TelegramKeyboard;
  kind: TelegramMessageKind;
  message: string;
  shouldScheduleRetry: boolean;
  userId: string;
  userLanguage: 'en' | 'fr';
  vin: string;
}

@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);

  constructor(
    private readonly telegramMuteService: TelegramMuteService,
    private readonly telegramContextService: TelegramContextService,
    private readonly telegramBotUpdateService: TelegramBotUpdateService,
    private readonly telegramSendFailurePolicy: TelegramSendFailurePolicy,
    private readonly telegramMessageSender: TelegramMessageSender,
  ) { }

  public async sendSentryAlert(
    userId: string,
    alertInfo: TelegramAlertInfo,
    userLanguage: 'en' | 'fr',
    keyboard?: TelegramKeyboard,
    shouldScheduleRetry = true,
  ): Promise<boolean> {
    const message = formatSentryAlertMessage(alertInfo, userLanguage);
    return await this.sendAlert({ keyboard, kind: telegramMessageKinds.sentryAlert, message, shouldScheduleRetry, userId, userLanguage, vin: alertInfo.vin });
  }

  public async sendBreakInAlert(
    userId: string,
    alertInfo: TelegramAlertInfo,
    userLanguage: 'en' | 'fr',
    keyboard?: TelegramKeyboard,
    shouldScheduleRetry = true,
  ): Promise<boolean> {
    const message = formatBreakInAlertMessage(alertInfo, userLanguage);
    return await this.sendAlert({ keyboard, kind: telegramMessageKinds.breakInAlert, message, shouldScheduleRetry, userId, userLanguage, vin: alertInfo.vin });
  }

  public async sendPanicAlert(
    userId: string,
    alertInfo: TelegramAlertInfo,
    userLanguage: 'en' | 'fr',
    keyboard?: TelegramKeyboard,
    shouldScheduleRetry = true,
  ): Promise<boolean> {
    const message = formatPanicAlertMessage(alertInfo, userLanguage);
    return await this.sendAlert({ keyboard, kind: telegramMessageKinds.panicAlert, message, shouldScheduleRetry, userId, userLanguage, vin: alertInfo.vin });
  }

  public async sendCounterMeasureNotice(
    userId: string,
    alertInfo: { vin: string, display_name?: string },
    userLanguage: 'en' | 'fr',
    counterMeasures: CounterMeasure[],
  ): Promise<TelegramDeliveryResult> {
    return await this.sendNotice(userId, formatCounterMeasureMessage(alertInfo, userLanguage, counterMeasures), telegramMessageKinds.counterMeasureNotice);
  }

  public async sendLateSentrySummary(
    userId: string,
    summary: LateSentrySummary,
    userLanguage: 'en' | 'fr',
    displayName?: string,
  ): Promise<TelegramDeliveryResult> {
    return await this.sendNotice(userId, formatLateSentrySummaryMessage(summary, displayName, userLanguage), telegramMessageKinds.lateSentrySummary);
  }

  private async sendAlert(request: TelegramAlertRequest): Promise<boolean> {
    this.logger.debug(`[OPTIMIZATION] Using provided language: ${request.userLanguage} for user: ${request.userId}`);
    const chatId = await this.findAlertChatId(request);

    return chatId === null ? false : await this.deliverAlert(request, chatId);
  }

  private async findAlertChatId({ kind, userId }: TelegramAlertRequest): Promise<string | null> {
    if (await this.telegramMuteService.checkIsNotificationMuted(userId)) {
      this.logMuted(userId, kind);
      return null;
    }

    const chatId = await this.telegramContextService.getChatIdFromUserId(userId);
    if (!chatId) {
      this.logger.warn(`⚠️ No chat_id found for user: ${userId}`);
    }
    return chatId || null;
  }

  private async deliverAlert(request: TelegramAlertRequest, chatId: string): Promise<boolean> {
    const { kind, shouldScheduleRetry, userId } = request;
    const send = this.buildAlertSend(request, chatId);

    try {
      await this.telegramBotUpdateService.ensureUserIsUpToDate(userId, chatId, request.userLanguage);
      return this.shouldSimulateMessage(request.vin) ? await this.simulateMessage(userId, 'alert', request.vin) : await send(TelegramSendAttempt.Request);
    } catch (error) {
      await this.telegramSendFailurePolicy.handle(error, { kind, retrySend: () => send(TelegramSendAttempt.Retry), shouldScheduleRetry, userId });
      return false;
    }
  }

  private buildAlertSend({ keyboard, kind, message }: TelegramAlertRequest, chatId: string): (attempt: TelegramSendAttempt) => Promise<boolean> {
    const options = keyboard ? { keyboard } : undefined;

    return (attempt) => this.telegramMessageSender.send(chatId, message, options, attempt, kind.priority);
  }

  private async sendNotice(userId: string, message: string, kind: TelegramMessageKind): Promise<TelegramDeliveryResult> {
    if (await this.telegramMuteService.checkIsNotificationMuted(userId)) {
      this.logMuted(userId, kind);
      return { isDelivered: false };
    }

    const chatId = await this.telegramContextService.getChatIdFromUserId(userId);
    return chatId ? { isDelivered: await this.deliverNotice(userId, chatId, message, kind) } : { isDelivered: false };
  }

  private async deliverNotice(userId: string, chatId: string, message: string, kind: TelegramMessageKind): Promise<boolean> {
    const send = (attempt: TelegramSendAttempt): Promise<boolean> => this.telegramMessageSender.send(chatId, message, undefined, attempt, kind.priority);

    try {
      return await send(TelegramSendAttempt.Request);
    } catch (error) {
      await this.telegramSendFailurePolicy.handle(error, { kind, retrySend: () => send(TelegramSendAttempt.Retry), shouldScheduleRetry: true, userId });
      return false;
    }
  }

  private logMuted(userId: string, { messageType }: TelegramMessageKind): void {
    this.logger.log(`🔕 ${messageType.charAt(0).toUpperCase()}${messageType.slice(1)} suppressed for muted user ${userId}`);
  }

  private shouldSimulateMessage(vin?: string): boolean {
    const isTestVin = vin === 'VIN-1' || vin === 'VIN-2';
    const simulateDelay = process.env.SIMULATE_TELEGRAM_DELAY_MS;

    return isTestVin && !!simulateDelay;
  }

  private async simulateMessage(userId: string, type: 'alert' | 'message', vin?: string): Promise<boolean> {
    const delay = type === 'alert' ? 200 : parseInt(process.env.SIMULATE_TELEGRAM_DELAY_MS || '0');

    await new Promise(resolve => setTimeout(resolve, delay));

    this.logger.log(`📱 [SIMULATED] ${type === 'alert' ? 'Sentry alert' : 'Telegram message'} sent to ${userId} for VIN ${vin}`);

    return true;
  }
}
