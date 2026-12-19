import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';

import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { QuietPlace } from '../enums/quiet-place.enum';
import { DatedPlaceObservations, StoredPlaceFlag } from './quiet-location.types';
import { extractPlaceObservations, resolvePresentPlaces } from './vehicle-location.util';

describe('The vehicle location rules', () => {
  const fakeObservedAt = new Date('2026-12-19T10:00:00.000Z');
  const maxAgeMs = 24 * 60 * 60 * 1000;
  const hoursBefore = (hours: number): Date => new Date(fakeObservedAt.getTime() - hours * 60 * 60 * 1000);
  const withoutObservation: DatedPlaceObservations = { observations: [], observedAt: fakeObservedAt };
  const buildMessage = (data: Array<{ key: string; value: Record<string, unknown> }>): TelemetryMessage =>
    plainToInstance(TelemetryMessage, { createdAt: fakeObservedAt.toISOString(), data, isResend: false, vin: 'VIN123' });

  describe('The extractPlaceObservations() function', () => {
    describe('When the message reports two places', () => {
      it('should return one observation per reported place', () => {
        const message = buildMessage([
          { key: 'LocatedAtHome', value: { booleanValue: true } },
          { key: 'SentryMode', value: { stringValue: 'Armed' } },
          { key: 'LocatedAtWork', value: { stringValue: 'false' } },
        ]);

        expect(extractPlaceObservations(message)).toStrictEqual([
          { isPresent: true, place: QuietPlace.Home },
          { isPresent: false, place: QuietPlace.Work },
        ]);
      });
    });

    describe('When the message reports no place', () => {
      it('should return no observation', () => {
        expect(extractPlaceObservations(buildMessage([{ key: 'SentryMode', value: { stringValue: 'Aware' } }]))).toStrictEqual([]);
      });
    });
  });

  describe('The resolvePresentPlaces() function', () => {
    describe('When the stored flags are recent', () => {
      const storedFlags: StoredPlaceFlag[] = [
        { isPresent: true, observedAt: hoursBefore(2), place: QuietPlace.Home },
        { isPresent: false, observedAt: hoursBefore(2), place: QuietPlace.Work },
      ];

      it('should return the places where the vehicle is', () => {
        expect(resolvePresentPlaces(storedFlags, withoutObservation, maxAgeMs)).toStrictEqual([QuietPlace.Home]);
      });
    });

    describe('When a stored flag is older than the max age', () => {
      it('should not report the vehicle there anymore', () => {
        const storedFlags = [{ isPresent: true, observedAt: hoursBefore(25), place: QuietPlace.Home }];

        expect(resolvePresentPlaces(storedFlags, withoutObservation, maxAgeMs)).toStrictEqual([]);
      });
    });

    describe('When a stored flag was forgotten', () => {
      it('should not report the vehicle there', () => {
        const storedFlags = [{ isPresent: null, observedAt: hoursBefore(1), place: QuietPlace.Home }];

        expect(resolvePresentPlaces(storedFlags, withoutObservation, maxAgeMs)).toStrictEqual([]);
      });
    });

    describe('When the current message reports a place itself', () => {
      it('should use the message over a stale stored flag', () => {
        const storedFlags = [{ isPresent: false, observedAt: hoursBefore(72), place: QuietPlace.Home }];
        const current = { observations: [{ isPresent: true, place: QuietPlace.Home }], observedAt: fakeObservedAt };

        expect(resolvePresentPlaces(storedFlags, current, maxAgeMs)).toStrictEqual([QuietPlace.Home]);
      });

      it('should use the message when it says the vehicle left', () => {
        const storedFlags = [{ isPresent: true, observedAt: hoursBefore(1), place: QuietPlace.Home }];
        const current = { observations: [{ isPresent: false, place: QuietPlace.Home }], observedAt: fakeObservedAt };

        expect(resolvePresentPlaces(storedFlags, current, maxAgeMs)).toStrictEqual([]);
      });
    });

    describe('When the stored flag was observed after the message', () => {
      it('should use what the message itself reports for its own time', () => {
        const storedFlags = [{ isPresent: false, observedAt: new Date(fakeObservedAt.getTime() + 60_000), place: QuietPlace.Home }];
        const current = { observations: [{ isPresent: true, place: QuietPlace.Home }], observedAt: fakeObservedAt };

        expect(resolvePresentPlaces(storedFlags, current, maxAgeMs)).toStrictEqual([QuietPlace.Home]);
      });

      it('should not use the stored flag for an event that happened before it, such as a late alarm', () => {
        const storedFlags = [{ isPresent: true, observedAt: new Date(fakeObservedAt.getTime() + 4 * 60 * 60 * 1000), place: QuietPlace.Home }];

        expect(resolvePresentPlaces(storedFlags, withoutObservation, maxAgeMs)).toStrictEqual([]);
      });
    });

    describe('When nothing is stored and the message reports the vehicle at work', () => {
      it('should report the vehicle at work', () => {
        const current = { observations: [{ isPresent: true, place: QuietPlace.Work }], observedAt: fakeObservedAt };

        expect(resolvePresentPlaces([], current, maxAgeMs)).toStrictEqual([QuietPlace.Work]);
      });
    });
  });
});
