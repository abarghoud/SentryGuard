import { listConsentChanges, shouldRequestConsent, shouldShowFullConsentText } from './consent-gate.helpers';

describe('The shouldRequestConsent() function', () => {
  describe('When the consent status is not loaded yet', () => {
    it('should not request consent', () => {
      expect(shouldRequestConsent(undefined, true)).toBe(false);
    });
  });

  describe('When the user has a valid consent', () => {
    it('should not request consent', () => {
      expect(shouldRequestConsent({ hasConsent: true }, true)).toBe(false);
    });
  });

  describe('When the consent is missing and the onboarding is complete', () => {
    it('should request consent', () => {
      expect(shouldRequestConsent({ hasConsent: false }, true)).toBe(true);
    });
  });

  describe('When the consent is missing and the onboarding is not complete', () => {
    it('should let the onboarding handle the consent step', () => {
      expect(shouldRequestConsent({ hasConsent: false }, false)).toBe(false);
    });
  });

  describe('When the consent is missing because it was revoked', () => {
    it('should request consent', () => {
      expect(shouldRequestConsent({ hasConsent: false, isRevoked: true }, true)).toBe(true);
    });
  });
});

describe('The listConsentChanges() function', () => {
  const consentText = { appTitle: 'SentryGuard', locale: 'fr', partnerName: 'SentryGuardOrg', text: 'Full text', version: 'v3' };
  const quietLocationsChange = { description: 'The vehicle only says yes or no', title: 'Quiet locations' };

  describe('When the consent text is not loaded yet', () => {
    it('should list no change', () => {
      expect(listConsentChanges(undefined)).toStrictEqual([]);
    });
  });

  describe('When the API sends no summary of the changes', () => {
    it('should list no change', () => {
      expect(listConsentChanges(consentText)).toStrictEqual([]);
    });
  });

  describe('When the API sends a summary of the changes', () => {
    it('should list the changes', () => {
      expect(listConsentChanges({ ...consentText, changes: [quietLocationsChange] })).toStrictEqual([quietLocationsChange]);
    });
  });
});

describe('The shouldShowFullConsentText() function', () => {
  const quietLocationsChange = { description: 'The vehicle only says yes or no', title: 'Quiet locations' };

  describe('When there is no summary of the changes', () => {
    it('should show the full text', () => {
      expect(shouldShowFullConsentText([], false)).toBe(true);
    });
  });

  describe('When there is a summary and the full text is folded', () => {
    it('should hide the full text', () => {
      expect(shouldShowFullConsentText([quietLocationsChange], false)).toBe(false);
    });
  });

  describe('When there is a summary and the user unfolded the full text', () => {
    it('should show the full text', () => {
      expect(shouldShowFullConsentText([quietLocationsChange], true)).toBe(true);
    });
  });
});
