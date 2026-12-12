const DEFAULT_TELEGRAM_STALLED_RETRY_DELAY_MS = 1_000;

const resolvePositiveInt = (envName: string, defaultValue: number): number => {
  const parsed = Number.parseInt(process.env[envName] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
};

export const TELEGRAM_STALLED_RETRY_DELAY_MS = resolvePositiveInt(
  'TELEGRAM_STALLED_RETRY_DELAY_MS',
  DEFAULT_TELEGRAM_STALLED_RETRY_DELAY_MS
);
