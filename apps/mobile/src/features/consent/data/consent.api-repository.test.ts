import { mock, MockProxy } from 'jest-mock-extended';

import { ApiClientRequirements } from '../../../core/api/api-client';
import { ConsentTextResponse } from '../domain/entities';
import { ConsentApiRepository } from './consent.api-repository';

describe('The ConsentApiRepository class', () => {
  const expectedConsentText = { text: 'Consent text', version: 'v3' } as ConsentTextResponse;
  let mockClient: MockProxy<ApiClientRequirements>;
  let repository: ConsentApiRepository;

  beforeEach(() => {
    mockClient = mock<ApiClientRequirements>();
    mockClient.request.mockResolvedValue(expectedConsentText);
    repository = new ConsentApiRepository(mockClient);
  });

  describe('The getConsentText() method', () => {
    describe('When the user already accepted an earlier version', () => {
      let result: ConsentTextResponse;

      beforeEach(async () => {
        result = await repository.getConsentText('fr', 'v2');
      });

      it('should tell the API which version was accepted, so it summarizes what changed since', () => {
        expect(mockClient.request).toHaveBeenCalledWith('/consent/text?locale=fr&acceptedVersion=v2');
      });

      it('should return the consent text', () => {
        expect(result).toBe(expectedConsentText);
      });
    });

    describe('When the user accepted no version yet', () => {
      beforeEach(async () => {
        await repository.getConsentText('en');
      });

      it('should only ask for the text in the locale', () => {
        expect(mockClient.request).toHaveBeenCalledWith('/consent/text?locale=en');
      });
    });

    describe('When the accepted version holds characters that are not safe in a URL', () => {
      beforeEach(async () => {
        await repository.getConsentText('en', 'v2&locale=fr');
      });

      it('should encode it', () => {
        expect(mockClient.request).toHaveBeenCalledWith('/consent/text?locale=en&acceptedVersion=v2%26locale%3Dfr');
      });
    });
  });
});
