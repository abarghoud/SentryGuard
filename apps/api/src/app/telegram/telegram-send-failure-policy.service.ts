import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { TelegramError } from 'telegraf';

import { CaughtError } from '../../common/utils/caught-error';
import { RetryManager } from '../shared/retry-manager.service';
import type { ITelegramFailureHandler } from './interfaces/telegram-failure-handler.interface';
import { telegramFailureHandler } from './interfaces/telegram-failure-handler.interface';
import { TelegramChatThrottledError } from './telegram-chat-throttled.error';
import { telegramRetryManager } from './telegram-retry-manager.token';
import { TelegramSendFailureContext } from './telegram.types';

const RETRYABLE_TELEGRAM_STATUS_CODES = [429, 500, 502, 503, 504, 529];
const RETRYABLE_NETWORK_ERROR_CODES = ['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'ENOTFOUND'];

@Injectable()
export class TelegramSendFailurePolicy implements OnModuleDestroy {
  private readonly logger = new Logger(TelegramSendFailurePolicy.name);

  constructor(
    @Inject(telegramFailureHandler) private readonly failureHandler: ITelegramFailureHandler,
    @Inject(telegramRetryManager) private readonly retryManager: RetryManager,
  ) {}

  public async handle(error: unknown, context: TelegramSendFailureContext): Promise<void> {
    if (this.isBlockedBotFailure(error)) {
      await this.handleBlockedBot(error, context.userId);
    } else if (this.isRetryable(error) && context.shouldScheduleRetry) {
      this.scheduleRetry(error as Error, context);
    } else {
      this.logUnlessCallerReports(error, context);
      throw error;
    }
  }

  public onModuleDestroy(): void {
    this.retryManager.stop();
  }

  private isBlockedBotFailure(error: unknown): error is Error {
    return error instanceof Error && this.failureHandler.canHandle(error);
  }

  private async handleBlockedBot(error: Error, userId: string): Promise<void> {
    await this.failureHandler.handleFailure(error, userId);
    this.logger.log(`[TELEGRAM_FAILURE_HANDLED] Error handled for user ${userId}`);
  }

  private isRetryable(error: unknown): boolean {
    if (error instanceof TelegramError) {
      return RETRYABLE_TELEGRAM_STATUS_CODES.includes(error.code);
    }

    return error instanceof TelegramChatThrottledError || (error instanceof Error && RETRYABLE_NETWORK_ERROR_CODES.some((code) => error.message.includes(code)));
  }

  private scheduleRetry(error: Error, { kind, retrySend, userId }: TelegramSendFailureContext): void {
    this.logger.warn(`[TELEGRAM_RETRY] ${kind.messageType} to user ${userId} scheduled for retry`);
    this.retryManager.addToRetry(async () => { await retrySend(); }, error, `${kind.correlationPrefix}-${userId}-${Date.now()}`);
  }

  private logUnlessCallerReports(error: unknown, context: TelegramSendFailureContext): void {
    if (context.shouldScheduleRetry) {
      this.logSendFailure(error, context);
    }
  }

  private logSendFailure(error: unknown, { kind, userId }: TelegramSendFailureContext): void {
    this.logger.error(`❌ Failed to send ${kind.messageType} to user: ${userId}: ${new CaughtError(error).describe()}`);
  }
}
