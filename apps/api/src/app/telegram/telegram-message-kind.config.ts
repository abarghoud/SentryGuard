import { TelegramMessagePriority } from './telegram-message-priority.enum';
import { TelegramMessageKind } from './telegram.types';

export const telegramMessageKinds = {
  breakInAlert: { correlationPrefix: 'telegram-alert-breakin', messageType: 'break-in alert', priority: TelegramMessagePriority.Critical },
  counterMeasureNotice: { correlationPrefix: 'telegram-counter-measure', messageType: 'counter-measure notice', priority: TelegramMessagePriority.Regular },
  lateSentrySummary: { correlationPrefix: 'telegram-late-sentry-summary', messageType: 'late Sentry summary', priority: TelegramMessagePriority.Regular },
  panicAlert: { correlationPrefix: 'telegram-alert-panic', messageType: 'alarm alert', priority: TelegramMessagePriority.Critical },
  sentryAlert: { correlationPrefix: 'telegram-alert', messageType: 'sentry alert', priority: TelegramMessagePriority.Regular },
} satisfies Record<string, TelegramMessageKind>;
