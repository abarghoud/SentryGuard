jest.mock('expo-linking', () => ({
  parse: (url: string) => ({ queryParams: Object.fromEntries(new URL(url).searchParams) }),
}));

import { LoginFailure } from './login-failure.enum';
import { extractLoginFailureFromCallbackUrl } from './login-failure.util';

describe('The login failure helpers', () => {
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
});
