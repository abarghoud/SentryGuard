jest.mock('expo-linking', () => ({
  parse: (url: string) => ({ queryParams: Object.fromEntries(new URL(url).searchParams) }),
}));

import {
  extractLoginFailureFromCallbackUrl,
  extractMissingScopesFromCallbackUrl,
  extractTokenFromCallbackUrl,
  LoginFailure,
} from './auth.helpers';

describe('The auth helpers', () => {
  const callbackUrl = 'sentryguard://callback';

  describe('The extractLoginFailureFromCallbackUrl() function', () => {
    describe('When the callback carries a session token', () => {
      it('should return null', () => {
        expect(extractLoginFailureFromCallbackUrl(`${callbackUrl}#token=fake-jwt`)).toBeNull();
      });
    });

    describe('When the user cancelled the Tesla sign-in', () => {
      it.each(['login_cancelled', 'access_denied'])('should return Cancelled for %s', (error) => {
        expect(extractLoginFailureFromCallbackUrl(`${callbackUrl}?error=${error}`)).toBe(LoginFailure.Cancelled);
      });
    });

    describe('When the account is waiting for approval', () => {
      it('should return PendingApproval', () => {
        expect(extractLoginFailureFromCallbackUrl(`${callbackUrl}?error=user_not_approved`)).toBe(
          LoginFailure.PendingApproval
        );
      });
    });

    describe('When Tesla permissions are missing', () => {
      it('should return null so the permissions flow handles it', () => {
        expect(
          extractLoginFailureFromCallbackUrl(`${callbackUrl}?error=missing_permissions&missing=vehicle_device_data`)
        ).toBeNull();
      });
    });

    describe('When the authentication failed for another reason', () => {
      it.each(['authentication_failed', 'missing_parameters', 'server_error'])('should return Failed for %s', (error) => {
        expect(extractLoginFailureFromCallbackUrl(`${callbackUrl}?error=${error}`)).toBe(LoginFailure.Failed);
      });
    });
  });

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
