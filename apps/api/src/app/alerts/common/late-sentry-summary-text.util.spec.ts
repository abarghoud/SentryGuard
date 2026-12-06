import { LateSentrySummary } from '../sentry/late-sentry-summary.types';
import { describeLateSentrySummary } from './late-sentry-summary-text.util';

describe('The describeLateSentrySummary() function', () => {
  const fakeVin = 'XP7YGCEKXSB596540';

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-03T11:28:40.000Z') });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('When several detections from today reached us late', () => {
    const summary: LateSentrySummary = {
      claimId: '6f1c2f8e-1b9e-4a55-9a0b-2f7c1d4e8a10',
      detectionCount: 112,
      firstDetectedAt: new Date('2026-12-03T03:08:15.000Z'),
      lastDetectedAt: new Date('2026-12-03T11:21:37.000Z'),
      vin: fakeVin,
    };

    it('should give the count and the Paris time range in French', () => {
      expect(describeLateSentrySummary(summary, 'fr')).toBe(
        '112 événements Sentinelle, détectés entre 04:08 et 12:21 (heure de Paris), nous sont parvenus en retard.'
      );
    });

    it('should give the count and the Paris time range in English', () => {
      expect(describeLateSentrySummary(summary, 'en')).toBe(
        '112 Sentry events, detected between 04:08 and 12:21 (Paris time), reached us late.'
      );
    });
  });

  describe('When a single detection reached us late', () => {
    const summary: LateSentrySummary = {
      claimId: '6f1c2f8e-1b9e-4a55-9a0b-2f7c1d4e8a10',
      detectionCount: 1,
      firstDetectedAt: new Date('2026-12-03T03:08:15.000Z'),
      lastDetectedAt: new Date('2026-12-03T03:08:15.000Z'),
      vin: fakeVin,
    };

    it('should give its Paris time alone', () => {
      expect(describeLateSentrySummary(summary, 'en')).toBe('One Sentry event, detected at 04:08 (Paris time), reached us late.');
    });
  });

  describe('When the detections started on a previous day in Paris', () => {
    const summary: LateSentrySummary = {
      claimId: '6f1c2f8e-1b9e-4a55-9a0b-2f7c1d4e8a10',
      detectionCount: 30,
      firstDetectedAt: new Date('2026-12-02T22:10:00.000Z'),
      lastDetectedAt: new Date('2026-12-03T00:40:00.000Z'),
      vin: fakeVin,
    };

    it('should add the day to the times that are not today', () => {
      expect(describeLateSentrySummary(summary, 'fr')).toBe(
        '30 événements Sentinelle, détectés entre 2 déc. 23:10 et 01:40 (heure de Paris), nous sont parvenus en retard.'
      );
    });
  });
});
