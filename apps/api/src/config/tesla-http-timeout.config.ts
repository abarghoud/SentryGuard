const DEFAULT_TESLA_COMMAND_HTTP_TIMEOUT_MS = 15_000;
const DEFAULT_TESLA_TELEMETRY_CONFIG_HTTP_TIMEOUT_MS = 15_000;
const DEFAULT_TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS = 30_000;

const resolvePositiveInt = (envName: string, defaultValue: number): number => {
  const parsed = Number.parseInt(process.env[envName] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
};

export const TESLA_COMMAND_HTTP_TIMEOUT_MS = resolvePositiveInt(
  'TESLA_COMMAND_HTTP_TIMEOUT_MS',
  DEFAULT_TESLA_COMMAND_HTTP_TIMEOUT_MS
);

export const TESLA_TELEMETRY_CONFIG_HTTP_TIMEOUT_MS = resolvePositiveInt(
  'TESLA_TELEMETRY_CONFIG_HTTP_TIMEOUT_MS',
  DEFAULT_TESLA_TELEMETRY_CONFIG_HTTP_TIMEOUT_MS
);

export const TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS = resolvePositiveInt(
  'TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS',
  DEFAULT_TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS
);
