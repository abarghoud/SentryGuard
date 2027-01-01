import i18next from 'i18next';

import i18n from './i18n';

describe('The i18n instance', () => {
  const fakeKey = 'fakeKey';
  const fakeEnglishText = 'Fake english text';

  describe('The t() method', () => {
    describe('When the French translation is empty', () => {
      let result: string;

      beforeEach(() => {
        i18next.addResource('en', 'common', fakeKey, fakeEnglishText);
        i18next.addResource('fr', 'common', fakeKey, '');

        result = i18n.t(fakeKey, { lng: 'fr' });
      });

      it('should return the English text', () => {
        expect(result).toBe(fakeEnglishText);
      });
    });

    describe('When the French translation is filled', () => {
      const fakeFrenchText = 'Faux texte français';
      let result: string;

      beforeEach(() => {
        i18next.addResource('en', 'common', fakeKey, fakeEnglishText);
        i18next.addResource('fr', 'common', fakeKey, fakeFrenchText);

        result = i18n.t(fakeKey, { lng: 'fr' });
      });

      it('should return the French text', () => {
        expect(result).toBe(fakeFrenchText);
      });
    });
  });
});
