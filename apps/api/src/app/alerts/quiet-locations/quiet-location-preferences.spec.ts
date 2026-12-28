import { AlertEventType } from '../../../entities/alert-event.entity';
import { QuietPlace } from '../enums/quiet-place.enum';
import { QuietLocationPreferences } from './quiet-location-preferences';
import { QuietLocationSettings } from './quiet-location.types';

describe('The QuietLocationPreferences class', () => {
  const noQuietPlace: QuietLocationSettings = {
    quiet_at_favorites: false,
    quiet_at_home: false,
    quiet_at_work: false,
    quiet_includes_break_in: false,
  };
  const quietAtHome = new QuietLocationPreferences({ ...noQuietPlace, quiet_at_home: true });
  const quietAtHomeWithBreakIns = new QuietLocationPreferences({ ...noQuietPlace, quiet_at_home: true, quiet_includes_break_in: true });

  describe('The listPlaces() method', () => {
    describe('When work and favorites are quiet places', () => {
      let places: QuietPlace[];

      beforeEach(() => {
        const preferences = new QuietLocationPreferences({ ...noQuietPlace, quiet_at_favorites: true, quiet_at_work: true });

        places = preferences.listPlaces();
      });

      it('should list both places', () => {
        expect(places).toStrictEqual([QuietPlace.Favorite, QuietPlace.Work]);
      });
    });

    describe('When no place is quiet', () => {
      let places: QuietPlace[];

      beforeEach(() => {
        places = new QuietLocationPreferences(noQuietPlace).listPlaces();
      });

      it('should list nothing', () => {
        expect(places).toStrictEqual([]);
      });
    });
  });

  describe('The pauses() method', () => {
    describe('When the vehicle is at home and home is a quiet place', () => {
      const presentPlaces = [QuietPlace.Home];

      it('should pause a Sentry alert', () => {
        const isPaused = quietAtHome.pauses(AlertEventType.Sentry, presentPlaces);

        expect(isPaused).toBe(true);
      });

      it('should not pause a break-in alert', () => {
        const isPaused = quietAtHome.pauses(AlertEventType.BreakIn, presentPlaces);

        expect(isPaused).toBe(false);
      });

      it('should not pause the alarm', () => {
        const isPaused = quietAtHome.pauses(AlertEventType.Panic, presentPlaces);

        expect(isPaused).toBe(false);
      });
    });

    describe('When break-ins are included', () => {
      it('should pause a break-in alert at a quiet place', () => {
        const isPaused = quietAtHomeWithBreakIns.pauses(AlertEventType.BreakIn, [QuietPlace.Home]);

        expect(isPaused).toBe(true);
      });

      it('should never pause the alarm, even at a quiet place', () => {
        const isPaused = quietAtHomeWithBreakIns.pauses(AlertEventType.Panic, [QuietPlace.Home]);

        expect(isPaused).toBe(false);
      });

      it('should not pause a break-in alert elsewhere', () => {
        const isPaused = quietAtHomeWithBreakIns.pauses(AlertEventType.BreakIn, [QuietPlace.Work]);

        expect(isPaused).toBe(false);
      });
    });

    describe('When the vehicle is at a place that is not quiet', () => {
      it('should not pause a Sentry alert', () => {
        const isPaused = quietAtHome.pauses(AlertEventType.Sentry, [QuietPlace.Work]);

        expect(isPaused).toBe(false);
      });
    });

    describe('When the vehicle is not known to be anywhere', () => {
      it('should not pause a Sentry alert', () => {
        const isPaused = quietAtHomeWithBreakIns.pauses(AlertEventType.Sentry, []);

        expect(isPaused).toBe(false);
      });
    });
  });

  describe('The canPause() method', () => {
    describe('When only the break-in extension is on', () => {
      it('should not be able to pause any alert', () => {
        const preferences = new QuietLocationPreferences({ ...noQuietPlace, quiet_includes_break_in: true });
        const canPause = preferences.canPause(AlertEventType.Sentry);

        expect(canPause).toBe(false);
      });
    });

    describe('When a place is quiet without the break-in extension', () => {
      it('should be able to pause Sentry alerts', () => {
        const canPause = quietAtHome.canPause(AlertEventType.Sentry);

        expect(canPause).toBe(true);
      });

      it('should not be able to pause break-in alerts', () => {
        const canPause = quietAtHome.canPause(AlertEventType.BreakIn);

        expect(canPause).toBe(false);
      });
    });

    describe('When a place is quiet with the break-in extension', () => {
      it('should be able to pause break-in alerts', () => {
        const canPause = quietAtHomeWithBreakIns.canPause(AlertEventType.BreakIn);

        expect(canPause).toBe(true);
      });

      it('should not be able to pause the alarm', () => {
        const canPause = quietAtHomeWithBreakIns.canPause(AlertEventType.Panic);

        expect(canPause).toBe(false);
      });
    });
  });
});
