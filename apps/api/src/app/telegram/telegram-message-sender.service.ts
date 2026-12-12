import { Injectable, Logger } from '@nestjs/common';
import { TelegramError } from 'telegraf';

import { TELEGRAM_CHAT_MAX_WAIT_MS } from '../../config/telegram-chat-throttle.config';
import { TELEGRAM_REQUEST_TIMEOUT_MS } from '../../config/telegram-request-timeout.config';
import { TELEGRAM_STALLED_RETRY_DELAY_MS } from '../../config/telegram-stalled-retry.config';
import { CaughtError } from '../../common/utils/caught-error';
import { OperationTimeoutError } from '../../common/utils/operation-timeout.error';
import { withTimeout } from '../../common/utils/with-timeout.util';
import { TelegramBotService } from './telegram-bot.service';
import { TelegramChatThrottle } from './telegram-chat-throttle.service';
import { TelegramChatThrottledError } from './telegram-chat-throttled.error';
import { TelegramMessagePriority } from './telegram-message-priority.enum';
import { TelegramSendAttempt } from './telegram-send-attempt.enum';
import { TelegramChatTurn, TelegramMessageOptions } from './telegram.types';

const SEND_BUDGET_MS = 11_000;
const IMMEDIATE_RETRY_DELAYS_MS = [300, 1_000];
const MIN_ATTEMPT_BUDGET_MS = 1_000;
const STALLED_CONNECTION_ERROR_CODES = new Set(['ECONNRESET', 'EPIPE', 'ETIMEDOUT']);
const RATE_LIMIT_STATUS_CODE = 429;
const SERVER_ERROR_STATUS_CODE = 500;
const MILLISECONDS_PER_SECOND = 1_000;

interface TelegramSendRequest {
  attempt: TelegramSendAttempt;
  chatId: string;
  message: string;
  options?: TelegramMessageOptions;
  priority: TelegramMessagePriority;
}

interface TelegramSendState {
  deadline: number;
  hasRetriedRateLimit: boolean;
  hasRetriedStalledConnection: boolean;
  retryIndex: number;
}

interface ImmediateRetryDecision {
  delayMs: number;
  isStalledConnection: boolean;
}

@Injectable()
export class TelegramMessageSender {
  private readonly logger = new Logger(TelegramMessageSender.name);

  constructor(
    private readonly telegramBotService: TelegramBotService,
    private readonly telegramChatThrottle: TelegramChatThrottle
  ) {}

  public async send(
    chatId: string,
    message: string,
    options?: TelegramMessageOptions,
    attempt = TelegramSendAttempt.Request,
    priority = TelegramMessagePriority.Regular
  ): Promise<boolean> {
    const request = { attempt, chatId, message, options, priority };
    const state = { deadline: Date.now() + SEND_BUDGET_MS, hasRetriedRateLimit: false, hasRetriedStalledConnection: false, retryIndex: 0 };

    await this.takeChatTurn(request, state.deadline);
    return this.sendWithImmediateRetries(request, state);
  }

  private async takeChatTurn(request: TelegramSendRequest, deadline: number): Promise<void> {
    const turn = await this.telegramChatThrottle.waitForTurn(request.chatId, this.resolveMaxTurnWaitMs(request.priority, deadline));

    if (!turn.isGranted) {
      this.logger.warn(`[TELEGRAM_CHAT_THROTTLED] chat_id ${request.chatId} cannot take another message for ${turn.waitMs}ms, leaving this one to a later retry`);
      throw new TelegramChatThrottledError(request.chatId, turn.waitMs);
    }
  }

  private resolveMaxTurnWaitMs(priority: TelegramMessagePriority, deadline: number): number {
    const remainingBudgetMs = this.measureRemainingBudgetMs(deadline);
    return priority === TelegramMessagePriority.Critical ? remainingBudgetMs : Math.min(TELEGRAM_CHAT_MAX_WAIT_MS, remainingBudgetMs);
  }

  private measureRemainingBudgetMs(deadline: number): number {
    return deadline - Date.now() - MIN_ATTEMPT_BUDGET_MS;
  }

  private async sendWithImmediateRetries(request: TelegramSendRequest, state: TelegramSendState): Promise<boolean> {
    try {
      return await this.attemptSend(request, state);
    } catch (error) {
      return this.isRateLimited(error)
        ? this.retryAfterRateLimit(request, state, error)
        : this.retryImmediately(request, state, error);
    }
  }

  private async retryImmediately(request: TelegramSendRequest, state: TelegramSendState, error: unknown): Promise<boolean> {
    const decision = this.resolveImmediateRetry(error, state);
    if (decision === null) {
      throw error;
    }

    await this.waitForImmediateRetry(request.chatId, state.retryIndex, decision, error);
    return this.sendWithImmediateRetries(request, this.toNextSendState(state, decision));
  }

  private async retryAfterRateLimit(request: TelegramSendRequest, state: TelegramSendState, error: TelegramError): Promise<boolean> {
    const retryAfterMs = this.readRetryAfterMs(error);
    if (retryAfterMs !== null) {
      this.holdRateLimitedChat(request.chatId, retryAfterMs);
    }

    if (retryAfterMs === null || state.hasRetriedRateLimit || !(await this.waitOutRateLimit(request.chatId, state.deadline)).isGranted) {
      throw error;
    }

    return this.sendWithImmediateRetries(request, { ...state, hasRetriedRateLimit: true });
  }

  private async waitOutRateLimit(chatId: string, deadline: number): Promise<TelegramChatTurn> {
    return this.telegramChatThrottle.waitForTurn(chatId, this.measureRemainingBudgetMs(deadline));
  }

  private holdRateLimitedChat(chatId: string, retryAfterMs: number): void {
    this.telegramChatThrottle.holdChat(chatId, retryAfterMs);
    this.logger.warn(`[TELEGRAM_RATE_LIMITED] Telegram asked to leave chat_id ${chatId} alone for ${retryAfterMs}ms`);
  }

  private attemptSend(request: TelegramSendRequest, state: TelegramSendState): Promise<boolean> {
    const attemptTimeoutMs = Math.max(Math.min(TELEGRAM_REQUEST_TIMEOUT_MS, state.deadline - Date.now()), 1);
    const shouldUseFreshConnection = state.retryIndex > 0;

    return withTimeout(
      (signal) => this.telegramBotService.sendMessage(request.chatId, request.message, request.options, signal, shouldUseFreshConnection),
      attemptTimeoutMs,
      `Telegram notification ${request.attempt} timed out after ${attemptTimeoutMs}ms`
    );
  }

  private toNextSendState(state: TelegramSendState, decision: ImmediateRetryDecision): TelegramSendState {
    return {
      deadline: state.deadline,
      hasRetriedRateLimit: state.hasRetriedRateLimit,
      hasRetriedStalledConnection: state.hasRetriedStalledConnection || decision.isStalledConnection,
      retryIndex: state.retryIndex + 1,
    };
  }

  private async waitForImmediateRetry(chatId: string, retryIndex: number, decision: ImmediateRetryDecision, error: unknown): Promise<void> {
    this.logger.warn(
      `[TELEGRAM_IMMEDIATE_RETRY] Retrying send to chat_id ${chatId} on a fresh connection in ${decision.delayMs}ms ` +
      `(retry ${retryIndex + 1}/${IMMEDIATE_RETRY_DELAYS_MS.length}): ${new CaughtError(error).describe()}` +
      (decision.isStalledConnection ? ' (possible duplicate)' : '')
    );

    if (decision.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, decision.delayMs));
    }
  }

  private resolveImmediateRetry(error: unknown, state: TelegramSendState): ImmediateRetryDecision | null {
    const isStalledConnection = this.isStalledConnectionError(error);
    const delayMs = this.resolveImmediateRetryDelay(error, isStalledConnection, state);

    if (delayMs === null || Date.now() + delayMs + MIN_ATTEMPT_BUDGET_MS > state.deadline) {
      return null;
    }

    return { delayMs, isStalledConnection };
  }

  private resolveImmediateRetryDelay(error: unknown, isStalledConnection: boolean, state: TelegramSendState): number | null {
    if (state.retryIndex >= IMMEDIATE_RETRY_DELAYS_MS.length) {
      return null;
    }

    if (isStalledConnection) {
      return state.hasRetriedStalledConnection ? null : TELEGRAM_STALLED_RETRY_DELAY_MS;
    }

    return this.resolveRetryDelayForError(error, IMMEDIATE_RETRY_DELAYS_MS[state.retryIndex]);
  }

  private isStalledConnectionError(error: unknown): boolean {
    if (error instanceof OperationTimeoutError) {
      return true;
    }

    return new CaughtError(error).codes().some((code) => STALLED_CONNECTION_ERROR_CODES.has(code));
  }

  private resolveRetryDelayForError(error: unknown, backoffMs: number): number | null {
    if (error instanceof TelegramError) {
      return error.code >= SERVER_ERROR_STATUS_CODE ? backoffMs : null;
    }

    return new CaughtError(error).isTransientNetwork() ? backoffMs : null;
  }

  private isRateLimited(error: unknown): error is TelegramError {
    return error instanceof TelegramError && error.code === RATE_LIMIT_STATUS_CODE;
  }

  private readRetryAfterMs(error: TelegramError): number | null {
    const retryAfterSeconds = error.parameters?.retry_after;
    return typeof retryAfterSeconds === 'number' ? retryAfterSeconds * MILLISECONDS_PER_SECOND : null;
  }
}
