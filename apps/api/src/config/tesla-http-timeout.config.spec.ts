describe('The Tesla HTTP timeout configuration', () => {
  const originalEnv = process.env;

  const loadConfig = () => {
    let config: typeof import('./tesla-http-timeout.config') | undefined;

    jest.isolateModules(() => {
      config = jest.requireActual('./tesla-http-timeout.config');
    });

    return config as typeof import('./tesla-http-timeout.config');
  };

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('When no variable is set', () => {
    beforeEach(() => {
      process.env = { ...originalEnv };
      delete process.env.TESLA_COMMAND_HTTP_TIMEOUT_MS;
      delete process.env.TESLA_TELEMETRY_CONFIG_HTTP_TIMEOUT_MS;
      delete process.env.TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS;
    });

    it('should bound vehicle commands to 15 seconds', () => {
      expect(loadConfig().TESLA_COMMAND_HTTP_TIMEOUT_MS).toBe(15_000);
    });

    it('should bound telemetry configuration requests to 15 seconds', () => {
      expect(loadConfig().TESLA_TELEMETRY_CONFIG_HTTP_TIMEOUT_MS).toBe(15_000);
    });

    it('should bound the token refresh to 30 seconds', () => {
      expect(loadConfig().TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS).toBe(30_000);
    });
  });

  describe('When both variables are set', () => {
    beforeEach(() => {
      process.env = {
        ...originalEnv,
        TESLA_COMMAND_HTTP_TIMEOUT_MS: '3000',
        TESLA_TELEMETRY_CONFIG_HTTP_TIMEOUT_MS: '8000',
        TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS: '20000',
      };
    });

    it('should use the command timeout from the environment', () => {
      expect(loadConfig().TESLA_COMMAND_HTTP_TIMEOUT_MS).toBe(3_000);
    });

    it('should use the telemetry configuration timeout from the environment', () => {
      expect(loadConfig().TESLA_TELEMETRY_CONFIG_HTTP_TIMEOUT_MS).toBe(8_000);
    });

    it('should use the refresh timeout from the environment', () => {
      expect(loadConfig().TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS).toBe(20_000);
    });
  });

  describe('When a variable is not a positive integer', () => {
    beforeEach(() => {
      process.env = {
        ...originalEnv,
        TESLA_COMMAND_HTTP_TIMEOUT_MS: '0',
        TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS: 'abc',
      };
    });

    it('should fall back to the default command timeout', () => {
      expect(loadConfig().TESLA_COMMAND_HTTP_TIMEOUT_MS).toBe(15_000);
    });

    it('should fall back to the default refresh timeout', () => {
      expect(loadConfig().TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS).toBe(30_000);
    });
  });
});
