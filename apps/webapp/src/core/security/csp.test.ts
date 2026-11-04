import { buildCspHeader, isLocaleRoute } from './csp';

describe('The buildCspHeader() function', () => {
  describe('When in production', () => {
    it('should not allow unsafe-eval', () => {
      expect(buildCspHeader(true)).not.toContain('unsafe-eval');
    });

    it('should only let the page connect to itself and its third parties', () => {
      expect(buildCspHeader(true)).toContain(
        "connect-src 'self' https://api.rollbar.com https://client.crisp.chat wss://client.relay.crisp.chat wss://stream.relay.crisp.chat;"
      );
    });

    it('should deny framing of the page', () => {
      expect(buildCspHeader(true)).toContain("frame-ancestors 'none'");
    });

    it('should allow the Crisp and BuyMeACoffee third parties', () => {
      expect(buildCspHeader(true)).toContain('https://client.crisp.chat');
    });
  });

  describe('When in development', () => {
    it('should allow unsafe-eval for React Refresh', () => {
      expect(buildCspHeader(false)).toContain("'unsafe-eval'");
    });
  });
});

describe('The isLocaleRoute() function', () => {
  describe('When the path is a public locale route', () => {
    it('should return true for FAQ route', () => {
      expect(isLocaleRoute('/en/faq')).toBe(true);
    });

    it('should return true for supporters route', () => {
      expect(isLocaleRoute('/en/supporters')).toBe(true);
    });
  });

  describe('When the path is not a locale route', () => {
    it('should return false', () => {
      expect(isLocaleRoute('/download')).toBe(false);
    });
  });
});
