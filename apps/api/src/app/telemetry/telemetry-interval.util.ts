import { TELEMETRY_CONFIG } from './telemetry-config.constants';

export const resolveSentryModeIntervalSeconds = (): number =>
  parseInt(process.env.SENTRY_MODE_INTERVAL_SECONDS ?? String(TELEMETRY_CONFIG.DEFAULT_SENTRY_MODE_INTERVAL), 10);
