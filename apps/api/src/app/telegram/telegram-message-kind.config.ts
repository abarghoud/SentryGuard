import { TelegramMessageKind } from './telegram.types';

export const telegramMessageKinds = {
  breakInAlert: { correlationPrefix: 'telegram-alert-breakin', messageType: 'break-in alert' },
  counterMeasureNotice: { correlationPrefix: 'telegram-counter-measure', messageType: 'counter-measure notice' },
  lateSentrySummary: { correlationPrefix: 'telegram-late-sentry-summary', messageType: 'late Sentry summary' },
  sentryAlert: { correlationPrefix: 'telegram-alert', messageType: 'sentry alert' },
} satisfies Record<string, TelegramMessageKind>;
