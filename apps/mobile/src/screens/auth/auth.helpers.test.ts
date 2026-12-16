jest.mock('expo-linking', () => ({
  parse: (url: string) => ({ queryParams: Object.fromEntries(new URL(url).searchParams) }),
}));

import { extractMissingScopesFromCallbackUrl, extractTokenFromCallbackUrl } from './auth.helpers';

describe('The auth helpers', () => {
  const callbackUrl = 'sentryguard://callback';

  describe('The extractMissingScopesFromCallbackUrl() function', () => {
    describe('When the callback reports missing permissions', () => {
      it('should return the missing scopes', () => {
        expect(
          extractMissingScopesFromCallbackUrl(
            `${callbackUrl}?error=missing_permissions&missing=vehicle_device_data%2Coffline_access`
          )
        ).toStrictEqual(['vehicle_device_data', 'offline_access']);
      });
    });

    describe('When the callback reports another error', () => {
      it('should return null', () => {
        expect(extractMissingScopesFromCallbackUrl(`${callbackUrl}?error=user_not_approved`)).toBeNull();
      });
    });
  });

  describe('The extractTokenFromCallbackUrl() function', () => {
    describe('When the token is in the hash', () => {
      it('should return the decoded token', () => {
        expect(extractTokenFromCallbackUrl(`${callbackUrl}#token=fake%2Ejwt`)).toBe('fake.jwt');
      });
    });

    describe('When the callback reports an error', () => {
      it('should return null', () => {
        expect(extractTokenFromCallbackUrl(`${callbackUrl}?error=login_cancelled`)).toBeNull();
      });
    });

    describe('When an encoded token is smuggled inside the error', () => {
      it('should return null', () => {
        expect(
          extractTokenFromCallbackUrl(`${callbackUrl}?error=x%23token%3Dattacker%26token%3Dattacker`)
        ).toBeNull();
      });
    });
  });
});
