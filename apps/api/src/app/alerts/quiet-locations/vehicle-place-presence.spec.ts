import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';

import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { QuietPlace } from '../enums/quiet-place.enum';
import { PlaceObservations } from './place-observations';
import { StoredPlaceFlag } from './quiet-location.types';
import { VehiclePlacePresence } from './vehicle-place-presence';

describe('The VehiclePlacePresence class', () => {
  const fakeMessageTime = new Date('2026-12-19T10:00:00.000Z');
  const millisecondsPerHour = 60 * 60 * 1000;
  const freshness = { lateFlagToleranceMs: 5 * 60 * 1000, maxFlagAgeMs: 24 * millisecondsPerHour };
  const secondsAfterMessage = (seconds: number): Date => new Date(fakeMessageTime.getTime() + seconds * 1000);
  const hoursBeforeMessage = (hours: number): Date => new Date(fakeMessageTime.getTime() - hours * millisecondsPerHour);
  const hoursAfterMessage = (hours: number): Date => new Date(fakeMessageTime.getTime() + hours * millisecondsPerHour);
  const buildObservations = (data: Array<{ key: string; value: Record<string, unknown> }>): PlaceObservations => {
    const telemetryMessage = plainToInstance(TelemetryMessage, {
      createdAt: fakeMessageTime.toISOString(),
      data,
      isResend: false,
      vin: 'VIN123',
    });

    return new PlaceObservations(telemetryMessage);
  };
  const withoutObservation = buildObservations([]);
  const observedAtHome = buildObservations([{ key: 'LocatedAtHome', value: { booleanValue: true } }]);
  const observedAwayFromHome = buildObservations([{ key: 'LocatedAtHome', value: { booleanValue: false } }]);
  const listPresentPlaces = (storedFlags: StoredPlaceFlag[], observations: PlaceObservations): QuietPlace[] => {
    const presence = new VehiclePlacePresence(storedFlags, observations, freshness);

    return presence.listPresentPlaces();
  };

  describe('The listPresentPlaces() method', () => {
    describe('When the stored flags are recent', () => {
      it('should return the places where the vehicle is', () => {
        const storedFlags = [
          { isPresent: true, observedAt: hoursBeforeMessage(2), place: QuietPlace.Home },
          { isPresent: false, observedAt: hoursBeforeMessage(2), place: QuietPlace.Work },
        ];
        const presentPlaces = listPresentPlaces(storedFlags, withoutObservation);

        expect(presentPlaces).toStrictEqual([QuietPlace.Home]);
      });
    });

    describe('When a stored flag is older than the max age', () => {
      it('should not report the vehicle there anymore', () => {
        const storedFlags = [{ isPresent: true, observedAt: hoursBeforeMessage(25), place: QuietPlace.Home }];
        const presentPlaces = listPresentPlaces(storedFlags, withoutObservation);

        expect(presentPlaces).toStrictEqual([]);
      });
    });

    describe('When a stored flag was forgotten', () => {
      it('should not report the vehicle there', () => {
        const storedFlags = [{ isPresent: null, observedAt: hoursBeforeMessage(1), place: QuietPlace.Home }];
        const presentPlaces = listPresentPlaces(storedFlags, withoutObservation);

        expect(presentPlaces).toStrictEqual([]);
      });
    });

    describe('When the message reports a place itself', () => {
      it('should use the message over a stale stored flag', () => {
        const storedFlags = [{ isPresent: false, observedAt: hoursBeforeMessage(72), place: QuietPlace.Home }];
        const presentPlaces = listPresentPlaces(storedFlags, observedAtHome);

        expect(presentPlaces).toStrictEqual([QuietPlace.Home]);
      });

      it('should use the message when it says the vehicle left', () => {
        const storedFlags = [{ isPresent: true, observedAt: hoursBeforeMessage(1), place: QuietPlace.Home }];
        const presentPlaces = listPresentPlaces(storedFlags, observedAwayFromHome);

        expect(presentPlaces).toStrictEqual([]);
      });
    });

    describe('When the stored flag was observed after the message', () => {
      it('should use what the message itself reports for its own time', () => {
        const storedFlags = [{ isPresent: false, observedAt: hoursAfterMessage(1), place: QuietPlace.Home }];
        const presentPlaces = listPresentPlaces(storedFlags, observedAtHome);

        expect(presentPlaces).toStrictEqual([QuietPlace.Home]);
      });

      it('should not use a stored flag observed hours after the event, such as a break-in replayed from a backlog', () => {
        const storedFlags = [{ isPresent: true, observedAt: hoursAfterMessage(4), place: QuietPlace.Home }];
        const presentPlaces = listPresentPlaces(storedFlags, withoutObservation);

        expect(presentPlaces).toStrictEqual([]);
      });

      it('should use a stored flag observed two seconds after the event, as sent by a vehicle that just woke up', () => {
        const storedFlags = [{ isPresent: true, observedAt: secondsAfterMessage(2), place: QuietPlace.Home }];
        const presentPlaces = listPresentPlaces(storedFlags, withoutObservation);

        expect(presentPlaces).toStrictEqual([QuietPlace.Home]);
      });

      it('should not use a stored flag observed just past the tolerance', () => {
        const storedFlags = [{ isPresent: true, observedAt: secondsAfterMessage(301), place: QuietPlace.Home }];
        const presentPlaces = listPresentPlaces(storedFlags, withoutObservation);

        expect(presentPlaces).toStrictEqual([]);
      });
    });

    describe('When nothing is stored and the message reports the vehicle at home', () => {
      it('should report the vehicle at home', () => {
        const presentPlaces = listPresentPlaces([], observedAtHome);

        expect(presentPlaces).toStrictEqual([QuietPlace.Home]);
      });
    });
  });
});
