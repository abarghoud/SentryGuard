const DEFAULT_TELEGRAM_CHAT_MIN_INTERVAL_MS = 1_000;
const DEFAULT_TELEGRAM_CHAT_MAX_WAIT_MS = 2_000;

function resolvePositiveInt(envName: string, defaultValue: number): number {
  const parsed = parseInt(process.env[envName] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
}

export const TELEGRAM_CHAT_MIN_INTERVAL_MS = resolvePositiveInt('TELEGRAM_CHAT_MIN_INTERVAL_MS', DEFAULT_TELEGRAM_CHAT_MIN_INTERVAL_MS);

export const TELEGRAM_CHAT_MAX_WAIT_MS = resolvePositiveInt('TELEGRAM_CHAT_MAX_WAIT_MS', DEFAULT_TELEGRAM_CHAT_MAX_WAIT_MS);
