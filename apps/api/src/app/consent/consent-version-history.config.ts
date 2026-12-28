import { ConsentVersion } from './consent-version.types';

export const CONSENT_VERSION_HISTORY: ConsentVersion[] = [
  { describeChanges: null, version: 'v1' },
  { describeChanges: null, version: 'v2' },
  {
    describeChanges: (t) => [
      {
        description: t('If you turn them on, the vehicle only tells us, yes or no, whether it is at the Home, Work or a Favorite saved in its navigation. Never its position or the address of these places.'),
        title: t('New optional feature: quiet locations'),
      },
    ],
    version: 'v3',
  },
];
