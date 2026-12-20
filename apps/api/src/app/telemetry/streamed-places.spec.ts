import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import { QuietLocationSettings } from '../alerts/quiet-locations/quiet-location.types';
import { StreamedPlaces } from './streamed-places';
import { TelemetryFieldPatch } from './telemetry-config.types';

describe('The StreamedPlaces class', () => {
  const noQuietPlace: QuietLocationSettings = {
    quiet_at_favorites: false,
    quiet_at_home: false,
    quiet_at_work: false,
    quiet_includes_break_in: false,
  };
  const ownerQuietAtHome = { ...noQuietPlace, quiet_at_home: true };
  const ownerQuietAtFavorites = { ...noQuietPlace, quiet_at_favorites: true };
  const fakeFieldConfig = { interval_seconds: 30, resend_interval_seconds: 3600 };

  describe('The listUnstreamed() method', () => {
    describe('When two owners chose different places', () => {
      it('should list the places no owner chose', () => {
        const streamedPlaces = new StreamedPlaces([ownerQuietAtHome, ownerQuietAtFavorites]);
        const unstreamedPlaces = streamedPlaces.listUnstreamed();

        expect(unstreamedPlaces).toStrictEqual([QuietPlace.Work]);
      });
    });

    describe('When no owner chose a place', () => {
      it('should list every place', () => {
        const streamedPlaces = new StreamedPlaces([noQuietPlace]);
        const unstreamedPlaces = streamedPlaces.listUnstreamed();

        expect(unstreamedPlaces).toStrictEqual([QuietPlace.Favorite, QuietPlace.Home, QuietPlace.Work]);
      });
    });
  });

  describe('The toFieldPatch() method', () => {
    describe('When two owners chose different places', () => {
      let fieldPatch: TelemetryFieldPatch;

      beforeEach(() => {
        const streamedPlaces = new StreamedPlaces([ownerQuietAtHome, ownerQuietAtFavorites]);

        fieldPatch = streamedPlaces.toFieldPatch(fakeFieldConfig);
      });

      it('should stream the field of every chosen place', () => {
        expect(fieldPatch.fieldsToUpsert).toStrictEqual({ LocatedAtFavorite: fakeFieldConfig, LocatedAtHome: fakeFieldConfig });
      });

      it('should delete the field of the places nobody chose', () => {
        expect(fieldPatch.fieldsToDelete).toStrictEqual(['LocatedAtWork']);
      });
    });

    describe('When there is no owner', () => {
      let fieldPatch: TelemetryFieldPatch;

      beforeEach(() => {
        fieldPatch = new StreamedPlaces([]).toFieldPatch(fakeFieldConfig);
      });

      it('should stream no location field', () => {
        expect(fieldPatch.fieldsToUpsert).toStrictEqual({});
      });

      it('should delete every location field', () => {
        expect(fieldPatch.fieldsToDelete).toStrictEqual(['LocatedAtFavorite', 'LocatedAtHome', 'LocatedAtWork']);
      });
    });
  });
});
