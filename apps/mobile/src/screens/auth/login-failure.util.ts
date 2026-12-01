import * as Linking from 'expo-linking';

import { LoginFailure } from './login-failure.enum';

const cancelledLoginErrors = ['access_denied', 'login_cancelled'];
const missingPermissionsError = 'missing_permissions';
const userNotApprovedError = 'user_not_approved';

export function extractLoginFailureFromCallbackUrl(callbackUrl: string): LoginFailure | null {
  const error = Linking.parse(callbackUrl).queryParams?.error;

  if (typeof error !== 'string' || error === missingPermissionsError) {
    return null;
  }

  if (error === userNotApprovedError) {
    return LoginFailure.PendingApproval;
  }

  return cancelledLoginErrors.includes(error) ? LoginFailure.Cancelled : LoginFailure.Failed;
}
