import { ConsentChange, ConsentStatus, ConsentTextResponse } from '../../features/consent/domain/entities';

export function shouldRequestConsent(consentStatus: ConsentStatus | undefined, isOnboardingComplete: boolean): boolean {
  return isOnboardingComplete && consentStatus?.hasConsent === false;
}

export function listConsentChanges(consentText: ConsentTextResponse | undefined): ConsentChange[] {
  return consentText?.changes ?? [];
}

export function shouldShowFullConsentText(changes: ConsentChange[], isFullTextExpanded: boolean): boolean {
  return changes.length === 0 || isFullTextExpanded;
}
