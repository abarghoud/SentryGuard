const DEFAULT_SENTRY_MODE_INTERVAL_SECONDS = 30;

const configuredSentryModeInterval = process.env.SENTRY_MODE_INTERVAL_SECONDS ?? String(DEFAULT_SENTRY_MODE_INTERVAL_SECONDS);

export const SENTRY_MODE_INTERVAL_SECONDS = parseInt(configuredSentryModeInterval, 10);
