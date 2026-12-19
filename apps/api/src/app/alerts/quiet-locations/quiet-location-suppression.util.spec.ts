import { AlertEventType } from '../../../entities/alert-event.entity';
import { AlertSuppressionReason } from '../enums/alert-suppression-reason.enum';
import { QuietPlace } from '../enums/quiet-place.enum';
import { QuietLocationSettings } from './quiet-location.types';
import { isQuietLocationApplicable, resolveQuietLocationSuppression } from './quiet-location-suppression.util';

describe('The quiet location suppression rules', () => {
  const noQuietPlace: QuietLocationSettings = {
    quiet_at_favorites: false,
    quiet_at_home: false,
    quiet_at_work: false,
    quiet_includes_break_in: false,
  };
  const quietAtHome: QuietLocationSettings = { ...noQuietPlace, quiet_at_home: true };
  const quietAtHomeWithBreakIns: QuietLocationSettings = { ...quietAtHome, quiet_includes_break_in: true };

  describe('The resolveQuietLocationSuppression() function', () => {
    describe('When the vehicle is at home and home is a quiet place', () => {
      it('should suppress a Sentry alert', () => {
        expect(resolveQuietLocationSuppression(quietAtHome, [QuietPlace.Home], AlertEventType.Sentry)).toBe(AlertSuppressionReason.QuietLocation);
      });

      it('should not suppress a break-in alert', () => {
        expect(resolveQuietLocationSuppression(quietAtHome, [QuietPlace.Home], AlertEventType.BreakIn)).toBeNull();
      });

      it('should not suppress the alarm', () => {
        expect(resolveQuietLocationSuppression(quietAtHome, [QuietPlace.Home], AlertEventType.Panic)).toBeNull();
      });
    });

    describe('When break-ins are paused at quiet places too', () => {
      it('should suppress a break-in alert at a quiet place', () => {
        expect(resolveQuietLocationSuppression(quietAtHomeWithBreakIns, [QuietPlace.Home], AlertEventType.BreakIn)).toBe(AlertSuppressionReason.QuietLocation);
      });

      it('should never suppress the alarm, even at a quiet place', () => {
        expect(resolveQuietLocationSuppression(quietAtHomeWithBreakIns, [QuietPlace.Home], AlertEventType.Panic)).toBeNull();
      });

      it('should not suppress a break-in alert elsewhere', () => {
        expect(resolveQuietLocationSuppression(quietAtHomeWithBreakIns, [QuietPlace.Work], AlertEventType.BreakIn)).toBeNull();
      });
    });

    describe('When the vehicle is at work and work is a quiet place', () => {
      it('should suppress a Sentry alert', () => {
        expect(resolveQuietLocationSuppression({ ...noQuietPlace, quiet_at_work: true }, [QuietPlace.Work], AlertEventType.Sentry)).toBe(AlertSuppressionReason.QuietLocation);
      });
    });

    describe('When the vehicle is at a favorite and favorites are quiet places', () => {
      it('should suppress a Sentry alert', () => {
        expect(resolveQuietLocationSuppression({ ...noQuietPlace, quiet_at_favorites: true }, [QuietPlace.Favorite], AlertEventType.Sentry)).toBe(AlertSuppressionReason.QuietLocation);
      });
    });

    describe('When the vehicle is at a place that is not a quiet place', () => {
      it('should not suppress a Sentry alert', () => {
        expect(resolveQuietLocationSuppression(quietAtHome, [QuietPlace.Work], AlertEventType.Sentry)).toBeNull();
      });
    });

    describe('When the vehicle is not known to be anywhere', () => {
      it('should not suppress a Sentry alert', () => {
        expect(resolveQuietLocationSuppression(quietAtHomeWithBreakIns, [], AlertEventType.Sentry)).toBeNull();
      });
    });

    describe('When no quiet place is enabled', () => {
      it('should not suppress a Sentry alert at home', () => {
        expect(resolveQuietLocationSuppression(noQuietPlace, [QuietPlace.Home], AlertEventType.Sentry)).toBeNull();
      });
    });
  });

  describe('The isQuietLocationApplicable() function', () => {
    describe('When only the break-in extension is enabled', () => {
      it('should not apply to any alert', () => {
        expect(isQuietLocationApplicable({ ...noQuietPlace, quiet_includes_break_in: true }, AlertEventType.Sentry)).toBe(false);
      });
    });

    describe('When a place is enabled without the break-in extension', () => {
      it('should apply to Sentry alerts', () => {
        expect(isQuietLocationApplicable(quietAtHome, AlertEventType.Sentry)).toBe(true);
      });

      it('should not apply to break-in alerts', () => {
        expect(isQuietLocationApplicable(quietAtHome, AlertEventType.BreakIn)).toBe(false);
      });
    });

    describe('When a place is enabled with the break-in extension', () => {
      it('should apply to break-in alerts', () => {
        expect(isQuietLocationApplicable(quietAtHomeWithBreakIns, AlertEventType.BreakIn)).toBe(true);
      });

      it('should not apply to the alarm', () => {
        expect(isQuietLocationApplicable(quietAtHomeWithBreakIns, AlertEventType.Panic)).toBe(false);
      });
    });
  });
});
