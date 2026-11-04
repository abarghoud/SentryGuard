import * as Linking from 'expo-linking';

export enum LoginFailure {
  Cancelled = 'cancelled',
  Failed = 'failed',
  PendingApproval = 'pending_approval',
}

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

export function extractTokenFromCallbackUrl(callbackUrl: string): string | null {
  const parsedUrl = Linking.parse(callbackUrl);
  const token = parsedUrl.queryParams?.token;

  if (typeof token === 'string') {
    return token;
  }

  const hashToken = callbackUrl.match(/[#&]token=([^&]+)/)?.[1];
  return hashToken ? decodeURIComponent(hashToken) : null;
}

export function extractMissingScopesFromCallbackUrl(callbackUrl: string): string[] | null {
  const parsedUrl = Linking.parse(callbackUrl);

  if (parsedUrl.queryParams?.error !== missingPermissionsError) {
    return null;
  }

  const missing = parsedUrl.queryParams?.missing;
  if (typeof missing !== 'string' || missing.length === 0) {
    return [];
  }

  return missing.split(',').filter(Boolean);
}
