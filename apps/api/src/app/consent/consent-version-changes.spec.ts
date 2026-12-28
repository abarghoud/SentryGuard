import { ConsentVersionChanges } from './consent-version-changes';
import { CONSENT_VERSION_HISTORY } from './consent-version-history.config';
import { ConsentChange, ConsentChangesDescriber, ConsentTextTranslator, ConsentVersion } from './consent-version.types';

describe('The ConsentVersionChanges class', () => {
  describe('The listSince() method', () => {
    describe('When the history is the one of the application', () => {
      const listChanges = (version: string, locale: string, acceptedVersion: string | undefined): ConsentChange[] =>
        new ConsentVersionChanges(CONSENT_VERSION_HISTORY, version, locale).listSince(acceptedVersion);

      describe('When the user accepted the version just before quiet locations and the locale is English', () => {
        let changes: ConsentChange[];

        beforeEach(() => {
          changes = listChanges('v3', 'en', 'v2');
        });

        it('should list quiet locations as the only change', () => {
          expect(changes).toHaveLength(1);
        });

        it('should name the feature and say it is optional', () => {
          expect(changes[0].title).toBe('New optional feature: quiet locations');
        });

        it('should say what the vehicle tells and what it never tells', () => {
          expect(changes[0].description).toContain('Never its position or the address of these places.');
        });
      });

      describe('When the user accepted the version just before quiet locations and the locale is French', () => {
        let changes: ConsentChange[];

        beforeEach(() => {
          changes = listChanges('v3', 'fr', 'v2');
        });

        it('should name the feature in French', () => {
          expect(changes[0].title).toBe('Nouvelle fonction facultative : les lieux calmes');
        });

        it('should describe it in French', () => {
          expect(changes[0].description).toContain("Jamais sa position ni l'adresse de ces lieux.");
        });
      });

      describe('When the user only accepted the first version, whose successor has no recorded change', () => {
        it('should list nothing', () => {
          expect(listChanges('v3', 'en', 'v1')).toStrictEqual([]);
        });
      });

      describe.each(['__proto__', 'constructor', 'toString', 'hasOwnProperty'])(
        'When the requested version is the inherited object key %s',
        (inheritedKey) => {
          it('should list nothing', () => {
            expect(listChanges(inheritedKey, 'en', 'v2')).toStrictEqual([]);
          });
        }
      );
    });

    describe('When the history holds several described versions', () => {
      const describeChange = (title: string): ConsentChangesDescriber => (translate: ConsentTextTranslator) => [
        { description: translate(`${title} description`), title: translate(title) },
      ];
      const describeTwoChanges = (firstTitle: string, secondTitle: string): ConsentChangesDescriber => (translate: ConsentTextTranslator) => [
        ...describeChange(firstTitle)(translate),
        ...describeChange(secondTitle)(translate),
      ];
      const fakeHistory: ConsentVersion[] = [
        { describeChanges: null, version: 'v1' },
        { describeChanges: describeChange('Second version'), version: 'v2' },
        { describeChanges: describeTwoChanges('Third version', 'Third version again'), version: 'v3' },
        { describeChanges: describeChange('Fourth version'), version: 'v4' },
        { describeChanges: null, version: 'v5' },
        { describeChanges: describeChange('Sixth version'), version: 'v6' },
      ];
      const listTitles = (version: string, acceptedVersion: string | undefined): string[] => {
        const changes = new ConsentVersionChanges(fakeHistory, version, 'en').listSince(acceptedVersion);

        return changes.map((change) => change.title);
      };

      describe('When the user is two versions behind the requested one', () => {
        it('should list the changes of both versions, oldest first', () => {
          expect(listTitles('v4', 'v2')).toStrictEqual(['Third version', 'Third version again', 'Fourth version']);
        });

        it('should give each change its description', () => {
          const changes = new ConsentVersionChanges(fakeHistory, 'v4', 'en').listSince('v3');

          expect(changes).toStrictEqual([{ description: 'Fourth version description', title: 'Fourth version' }]);
        });
      });

      describe('When the user is one version behind the requested one', () => {
        it('should only list the changes of the requested version', () => {
          expect(listTitles('v4', 'v3')).toStrictEqual(['Fourth version']);
        });
      });

      describe('When the accepted version itself has no recorded change but every later one has', () => {
        it('should list the changes of every later version', () => {
          expect(listTitles('v4', 'v1')).toStrictEqual(['Second version', 'Third version', 'Third version again', 'Fourth version']);
        });
      });

      describe('When a version between the accepted one and the requested one has no recorded change', () => {
        it('should list nothing, so the user is shown the full text', () => {
          expect(listTitles('v6', 'v4')).toStrictEqual([]);
        });
      });

      describe('When the requested version itself has no recorded change', () => {
        it('should list nothing', () => {
          expect(listTitles('v5', 'v4')).toStrictEqual([]);
        });
      });

      describe('When the user already accepted the requested version', () => {
        it('should list nothing', () => {
          expect(listTitles('v4', 'v4')).toStrictEqual([]);
        });
      });

      describe('When the user accepted a later version than the requested one', () => {
        it('should list nothing', () => {
          expect(listTitles('v2', 'v4')).toStrictEqual([]);
        });
      });

      describe('When the accepted version is not given', () => {
        it('should list nothing', () => {
          expect(listTitles('v4', undefined)).toStrictEqual([]);
        });
      });

      describe('When the accepted version is not in the history', () => {
        it('should list nothing', () => {
          expect(listTitles('v4', 'v0')).toStrictEqual([]);
        });
      });

      describe('When the requested version is not in the history yet', () => {
        it('should list nothing', () => {
          expect(listTitles('v7', 'v4')).toStrictEqual([]);
        });
      });
    });
  });
});
