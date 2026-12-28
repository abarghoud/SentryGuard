import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';

import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { QuietPlace } from '../enums/quiet-place.enum';
import { PlaceObservations } from './place-observations';

describe('The PlaceObservations class', () => {
  const fakeCreatedAt = '2026-12-19T10:00:00.000Z';
  const buildObservations = (data: Array<{ key: string; value: Record<string, unknown> }>): PlaceObservations => {
    const telemetryMessage = plainToInstance(TelemetryMessage, { createdAt: fakeCreatedAt, data, isResend: false, vin: 'VIN123' });

    return new PlaceObservations(telemetryMessage);
  };
  const homeAndWorkObservations = buildObservations([
    { key: 'LocatedAtHome', value: { booleanValue: true } },
    { key: 'SentryMode', value: { stringValue: 'Armed' } },
    { key: 'LocatedAtWork', value: { stringValue: 'false' } },
  ]);
  const sentryOnlyObservations = buildObservations([{ key: 'SentryMode', value: { stringValue: 'Aware' } }]);

  describe('The observedAt property', () => {
    it('should be the time the vehicle sent the message', () => {
      expect(homeAndWorkObservations.observedAt).toStrictEqual(new Date(fakeCreatedAt));
    });
  });

  describe('The list() method', () => {
    describe('When the message reports two places', () => {
      it('should return one observation per reported place', () => {
        const observations = homeAndWorkObservations.list();

        expect(observations).toStrictEqual([
          { isPresent: true, place: QuietPlace.Home },
          { isPresent: false, place: QuietPlace.Work },
        ]);
      });
    });

    describe('When the message reports no place', () => {
      it('should return no observation', () => {
        const observations = sentryOnlyObservations.list();

        expect(observations).toStrictEqual([]);
      });
    });
  });

  describe('The findPresence() method', () => {
    describe('When the message reports the vehicle at the place', () => {
      it('should return true', () => {
        const presence = homeAndWorkObservations.findPresence(QuietPlace.Home);

        expect(presence).toBe(true);
      });
    });

    describe('When the message reports the vehicle away from the place', () => {
      it('should return false', () => {
        const presence = homeAndWorkObservations.findPresence(QuietPlace.Work);

        expect(presence).toBe(false);
      });
    });

    describe('When the message says nothing about the place', () => {
      it('should return null', () => {
        const presence = homeAndWorkObservations.findPresence(QuietPlace.Favorite);

        expect(presence).toBeNull();
      });
    });
  });
});
