const DEFAULT_QUIET_LOCATION_MAX_AGE_HOURS = 24;
const DEFAULT_QUIET_LOCATION_RESEND_INTERVAL_SECONDS = 3600;
const MILLISECONDS_PER_HOUR = 3_600_000;

function resolvePositiveInt(envName: string, defaultValue: number): number {
  const parsed = Number(process.env[envName]);
  const isPositiveInteger = Number.isInteger(parsed) && parsed > 0;

  return isPositiveInteger ? parsed : defaultValue;
}

export const QUIET_LOCATION_MAX_AGE_MS =
  resolvePositiveInt('QUIET_LOCATION_MAX_AGE_HOURS', DEFAULT_QUIET_LOCATION_MAX_AGE_HOURS) * MILLISECONDS_PER_HOUR;

export const QUIET_LOCATION_RESEND_INTERVAL_SECONDS = resolvePositiveInt(
  'QUIET_LOCATION_RESEND_INTERVAL_SECONDS',
  DEFAULT_QUIET_LOCATION_RESEND_INTERVAL_SECONDS
);
