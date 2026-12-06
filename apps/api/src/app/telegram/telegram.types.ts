export const CURRENT_BOT_UI_VERSION = 1;

export interface TelegramAlertInfo {
  detectedAt?: Date;
  display_name?: string;
  vin: string;
}

export interface TelegramKeyboard {
  inline_keyboard?: Array<Array<{ text: string; callback_data?: string; url?: string }>>;
  keyboard?: Array<Array<{ text: string }>>;
  one_time_keyboard?: boolean;
  resize_keyboard?: boolean;
}

export interface TelegramMessageOptions {
  keyboard?: TelegramKeyboard;
  parse_mode?: 'HTML' | 'Markdown' | 'MarkdownV2';
}

export interface TelegramDeliveryResult {
  isDelivered: boolean;
}

export interface TelegramMessageKind {
  correlationPrefix: string;
  messageType: string;
}

export interface TelegramSendFailureContext {
  kind: TelegramMessageKind;
  retrySend: () => Promise<unknown>;
  shouldScheduleRetry: boolean;
  userId: string;
}
