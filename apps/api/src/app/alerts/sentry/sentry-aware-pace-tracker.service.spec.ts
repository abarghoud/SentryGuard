import { SentryAwarePaceTracker } from './sentry-aware-pace-tracker.service';

describe('The SentryAwarePaceTracker class', () => {
  const fakeVin = 'XP7YGCEKXSB596540';
  const sixMinutesMs = 6 * 60_000;
  const firstDetectedAt = new Date('2026-12-03T11:00:00.000Z').getTime();
  let tracker: SentryAwarePaceTracker;

  const observe = (detectedAtMs: number, receivedAtMs: number, vin = fakeVin): { isArrivingAtLivePace: boolean } =>
    tracker.observe({ detectedAt: new Date(detectedAtMs), receivedAt: new Date(receivedAtMs), vin });

  beforeEach(() => {
    tracker = new SentryAwarePaceTracker();
  });

  describe('The observe() method', () => {
    describe('When it is the first Aware seen for the vehicle', () => {
      it('should not vouch for a live pace', () => {
        expect(observe(firstDetectedAt, firstDetectedAt + sixMinutesMs)).toStrictEqual({ isArrivingAtLivePace: false });
      });
    });

    describe('When the Aware arrive as far apart as the vehicle detected them, six minutes behind', () => {
      it('should see a live pace, so the lag comes from the vehicle clock', () => {
        observe(firstDetectedAt, firstDetectedAt + sixMinutesMs);

        expect(observe(firstDetectedAt + 70_000, firstDetectedAt + sixMinutesMs + 72_000)).toStrictEqual({ isArrivingAtLivePace: true });
      });
    });

    describe('When a backlog delivers Aware detected 70 seconds apart within milliseconds', () => {
      it('should not see a live pace', () => {
        observe(firstDetectedAt, firstDetectedAt + sixMinutesMs);

        expect(observe(firstDetectedAt + 70_000, firstDetectedAt + sixMinutesMs + 5)).toStrictEqual({ isArrivingAtLivePace: false });
      });
    });

    describe('When the vehicle comes back after an outage with Aware it kept', () => {
      it('should not see a live pace, since the lag jumped', () => {
        observe(firstDetectedAt, firstDetectedAt);

        expect(observe(firstDetectedAt + 5 * 60_000, firstDetectedAt + 8 * 60 * 60_000)).toStrictEqual({ isArrivingAtLivePace: false });
      });
    });

    describe('When an older Aware arrives after a newer one', () => {
      beforeEach(() => {
        observe(firstDetectedAt, firstDetectedAt + sixMinutesMs);
        observe(firstDetectedAt + 70_000, firstDetectedAt + sixMinutesMs + 70_000);
      });

      it('should not see a live pace', () => {
        expect(observe(firstDetectedAt + 30_000, firstDetectedAt + sixMinutesMs + 71_000)).toStrictEqual({ isArrivingAtLivePace: false });
      });

      it('should keep comparing with the newest Aware', () => {
        observe(firstDetectedAt + 30_000, firstDetectedAt + sixMinutesMs + 71_000);

        expect(observe(firstDetectedAt + 140_000, firstDetectedAt + sixMinutesMs + 141_000)).toStrictEqual({ isArrivingAtLivePace: true });
      });
    });

    describe('When the previous Aware came from another vehicle', () => {
      it('should not vouch for a live pace', () => {
        observe(firstDetectedAt, firstDetectedAt + sixMinutesMs, 'XP7YGCER6TB844202');

        expect(observe(firstDetectedAt + 70_000, firstDetectedAt + sixMinutesMs + 70_000)).toStrictEqual({ isArrivingAtLivePace: false });
      });
    });
  });
});
