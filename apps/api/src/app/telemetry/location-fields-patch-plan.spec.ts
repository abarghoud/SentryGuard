import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import { QuietLocationSettings } from '../alerts/quiet-locations/quiet-location.types';
import { LocationFieldsPatchPlan } from './location-fields-patch-plan';
import { TelemetryFieldPatch } from './telemetry-config.types';

describe('The LocationFieldsPatchPlan class', () => {
  const fakeLocationFieldConfig = { interval_seconds: 30, resend_interval_seconds: 3600 };
  const sentryField = { SentryMode: { interval_seconds: 30 } };
  const noRequestedChange: TelemetryFieldPatch = { fieldsToDelete: [], fieldsToUpsert: {} };
  const ownerQuietAtHome: QuietLocationSettings = {
    quiet_at_favorites: false,
    quiet_at_home: true,
    quiet_at_work: false,
    quiet_includes_break_in: false,
  };
  const allPlaces = [QuietPlace.Favorite, QuietPlace.Home, QuietPlace.Work];
  const allLocationFields = ['LocatedAtFavorite', 'LocatedAtHome', 'LocatedAtWork'];
  const buildPlan = (currentFields: string[], requestedPatch: TelemetryFieldPatch): LocationFieldsPatchPlan =>
    new LocationFieldsPatchPlan(currentFields, requestedPatch, [ownerQuietAtHome], fakeLocationFieldConfig);

  describe('When monitoring is added to a vehicle that streams nothing', () => {
    const plan = buildPlan([], { fieldsToDelete: [], fieldsToUpsert: sentryField });

    it('should stream the owner place with the monitoring field', () => {
      expect(plan.buildPatch().fieldsToUpsert).toStrictEqual({ ...sentryField, LocatedAtHome: fakeLocationFieldConfig });
    });

    it('should delete the fields of the places nobody chose', () => {
      expect(plan.buildPatch().fieldsToDelete).toStrictEqual(['LocatedAtFavorite', 'LocatedAtWork']);
    });

    it('should forget every stored place, since any value kept from an earlier configuration is stale', () => {
      expect(plan.listPlacesToForget()).toStrictEqual(allPlaces);
    });

    it('should have something to push', () => {
      expect(plan.isNoop()).toBe(false);
    });
  });

  describe('When a monitoring field is sent again to a vehicle that is already monitored', () => {
    const plan = buildPlan(['SentryMode', 'LocatedAtHome'], { fieldsToDelete: [], fieldsToUpsert: sentryField });

    it('should keep the stored value of the places that are still streamed', () => {
      expect(plan.listPlacesToForget()).toStrictEqual([QuietPlace.Favorite, QuietPlace.Work]);
    });
  });

  describe('When an owner changes a quiet place on a monitored vehicle', () => {
    const plan = buildPlan(['SentryMode'], noRequestedChange);

    it('should stream the place', () => {
      expect(plan.buildPatch().fieldsToUpsert).toStrictEqual({ LocatedAtHome: fakeLocationFieldConfig });
    });
  });

  describe('When the last monitoring field is removed', () => {
    const plan = buildPlan(['CenterDisplay', 'ChargePortLatch', 'LocatedAtHome'], {
      fieldsToDelete: ['CenterDisplay', 'ChargePortLatch'],
      fieldsToUpsert: {},
    });

    it('should remove every location field too', () => {
      expect(plan.buildPatch().fieldsToDelete).toStrictEqual(['CenterDisplay', 'ChargePortLatch', ...allLocationFields]);
    });

    it('should stream no location field', () => {
      expect(plan.buildPatch().fieldsToUpsert).toStrictEqual({});
    });

    it('should forget every stored place', () => {
      expect(plan.listPlacesToForget()).toStrictEqual(allPlaces);
    });
  });

  describe('When a monitoring field is removed while another one stays', () => {
    const plan = buildPlan(['SentryMode', 'CenterDisplay', 'ChargePortLatch', 'LocatedAtHome'], {
      fieldsToDelete: ['CenterDisplay', 'ChargePortLatch'],
      fieldsToUpsert: {},
    });

    it('should keep streaming the owner place', () => {
      expect(plan.buildPatch().fieldsToUpsert).toStrictEqual({ LocatedAtHome: fakeLocationFieldConfig });
    });
  });

  describe('When an owner changes a quiet place on a vehicle that streams nothing', () => {
    const plan = buildPlan([], noRequestedChange);

    it('should have nothing to push', () => {
      expect(plan.isNoop()).toBe(true);
    });
  });

  describe('When the vehicle only streams location fields', () => {
    const plan = buildPlan(['LocatedAtHome'], noRequestedChange);

    it('should remove them, since nothing is monitored', () => {
      expect(plan.buildPatch().fieldsToDelete).toStrictEqual(allLocationFields);
    });

    it('should have something to push', () => {
      expect(plan.isNoop()).toBe(false);
    });
  });

  describe('When the configuration is read again after a push whose answer was lost', () => {
    const plan = buildPlan(['SentryMode', 'LocatedAtWork'], noRequestedChange);

    it('should recognize a configuration that holds the requested fields and none of the deleted ones', () => {
      expect(plan.isAppliedIn(['SentryMode', 'LocatedAtHome'])).toBe(true);
    });

    it('should not recognize a configuration that still holds a deleted field', () => {
      expect(plan.isAppliedIn(['SentryMode', 'LocatedAtHome', 'LocatedAtWork'])).toBe(false);
    });

    it('should not recognize a configuration that lacks a requested field', () => {
      expect(plan.isAppliedIn(['SentryMode'])).toBe(false);
    });
  });
});
