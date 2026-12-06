export class TelegramChatThrottledError extends Error {
  constructor(
    public readonly chatId: string,
    public readonly waitMs: number
  ) {
    super(`Telegram chat_id ${chatId} cannot take another message for ${waitMs}ms, leaving it to a later retry`);
    this.name = 'TelegramChatThrottledError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
