import { Injectable } from '@nestjs/common';

import { TELEGRAM_CHAT_MIN_INTERVAL_MS } from '../../config/telegram-chat-throttle.config';
import { TelegramChatTurn } from './telegram.types';

@Injectable()
export class TelegramChatThrottle {
  private readonly nextTurnAtByChatId = new Map<string, number>();
  private readonly heldUntilByChatId = new Map<string, number>();

  public async waitForTurn(chatId: string, maxWaitMs: number): Promise<TelegramChatTurn> {
    const waitMs = this.measureWait(chatId);

    if (waitMs > maxWaitMs) {
      return { isGranted: false, waitMs };
    }

    this.nextTurnAtByChatId.set(chatId, Date.now() + waitMs + TELEGRAM_CHAT_MIN_INTERVAL_MS);
    await this.sleep(waitMs);
    return this.isHeld(chatId) ? await this.waitForTurn(chatId, maxWaitMs - waitMs) : { isGranted: true, waitMs };
  }

  public holdChat(chatId: string, durationMs: number): void {
    const heldUntil = Date.now() + durationMs;
    this.heldUntilByChatId.set(chatId, Math.max(this.heldUntilByChatId.get(chatId) ?? 0, heldUntil));
    this.nextTurnAtByChatId.set(chatId, Math.max(this.nextTurnAtByChatId.get(chatId) ?? 0, heldUntil));
  }

  private isHeld(chatId: string): boolean {
    return (this.heldUntilByChatId.get(chatId) ?? 0) > Date.now();
  }

  private measureWait(chatId: string): number {
    return Math.max((this.nextTurnAtByChatId.get(chatId) ?? 0) - Date.now(), 0);
  }

  private async sleep(durationMs: number): Promise<void> {
    if (durationMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, durationMs));
    }
  }
}
