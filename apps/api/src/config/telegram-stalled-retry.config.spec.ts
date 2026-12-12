describe('The Telegram stalled-connection retry configuration', () => {
  const originalEnv = process.env;

  const loadConfig = () => {
    let config: typeof import('./telegram-stalled-retry.config') | undefined;

    jest.isolateModules(() => {
      config = jest.requireActual('./telegram-stalled-retry.config');
    });

    return config as typeof import('./telegram-stalled-retry.config');
  };

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('When the variable is not set', () => {
    beforeEach(() => {
      process.env = { ...originalEnv };
      delete process.env.TELEGRAM_STALLED_RETRY_DELAY_MS;
    });

    it('should wait one second before retrying a stalled connection', () => {
      expect(loadConfig().TELEGRAM_STALLED_RETRY_DELAY_MS).toBe(1_000);
    });
  });

  describe('When the variable is set', () => {
    beforeEach(() => {
      process.env = { ...originalEnv, TELEGRAM_STALLED_RETRY_DELAY_MS: '2500' };
    });

    it('should use the delay from the environment', () => {
      expect(loadConfig().TELEGRAM_STALLED_RETRY_DELAY_MS).toBe(2_500);
    });
  });

  describe('When the variable is not a positive integer', () => {
    beforeEach(() => {
      process.env = { ...originalEnv, TELEGRAM_STALLED_RETRY_DELAY_MS: 'abc' };
    });

    it('should fall back to the default delay', () => {
      expect(loadConfig().TELEGRAM_STALLED_RETRY_DELAY_MS).toBe(1_000);
    });
  });
});
