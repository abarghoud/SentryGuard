import { AlertSuppression } from './alert-suppression';
import { AlertEvent, AlertEventSeverity, AlertEventType, AlertSuppressionBadge, AlertSuppressionReason } from './entities';

describe('The AlertSuppression class', () => {
  const sentAlert: AlertEvent = {
    created_at: '2026-12-19T10:00:00.000Z',
    id: 'alert-1',
    muted: false,
    severity: AlertEventSeverity.Warning,
    suppression_reason: null,
    type: AlertEventType.Sentry,
    vin: '5YJ3E1EA8KF123456',
  };
  const mutedAlert: AlertEvent = { ...sentAlert, suppression_reason: AlertSuppressionReason.Muted };
  const quietAlert: AlertEvent = { ...sentAlert, suppression_reason: AlertSuppressionReason.QuietLocation };
  const alertFromOlderApi: AlertEvent = { ...sentAlert, muted: true, suppression_reason: undefined };

  describe('The findReason() method', () => {
    describe('When the API gives the reason', () => {
      it('should return it', () => {
        const reason = new AlertSuppression(quietAlert).findReason();

        expect(reason).toBe(AlertSuppressionReason.QuietLocation);
      });
    });

    describe('When an older API only reports the muted flag', () => {
      it('should read it as a mute', () => {
        const reason = new AlertSuppression(alertFromOlderApi).findReason();

        expect(reason).toBe(AlertSuppressionReason.Muted);
      });
    });

    describe('When the alert was sent', () => {
      it('should return null', () => {
        const reason = new AlertSuppression(sentAlert).findReason();

        expect(reason).toBeNull();
      });
    });
  });

  describe('The isMuted() method', () => {
    it('should be true for a muted alert', () => {
      const isMuted = new AlertSuppression(mutedAlert).isMuted();

      expect(isMuted).toBe(true);
    });

    it('should be false for an alert paused by a quiet location', () => {
      const isMuted = new AlertSuppression(quietAlert).isMuted();

      expect(isMuted).toBe(false);
    });
  });

  describe('The isQuietLocation() method', () => {
    it('should be true for an alert paused by a quiet location', () => {
      const isQuietLocation = new AlertSuppression(quietAlert).isQuietLocation();

      expect(isQuietLocation).toBe(true);
    });

    it('should be false for a muted alert', () => {
      const isQuietLocation = new AlertSuppression(mutedAlert).isQuietLocation();

      expect(isQuietLocation).toBe(false);
    });
  });

  describe('The findBadge() method', () => {
    describe('When the alert was muted', () => {
      let badge: AlertSuppressionBadge | null;

      beforeEach(() => {
        badge = new AlertSuppression(mutedAlert).findBadge();
      });

      it('should return the muted badge', () => {
        expect(badge).toStrictEqual({
          detailKey: 'alerts.detail.notificationMuted',
          icon: 'bell.slash.fill',
          labelKey: 'alerts.muted',
        });
      });
    });

    describe('When the car was at a quiet location', () => {
      let badge: AlertSuppressionBadge | null;

      beforeEach(() => {
        badge = new AlertSuppression(quietAlert).findBadge();
      });

      it('should return the quiet location badge', () => {
        expect(badge).toStrictEqual({
          detailKey: 'alerts.detail.notificationQuietLocation',
          icon: 'moon.fill',
          labelKey: 'alerts.quietLocation',
        });
      });
    });

    describe('When the alert was sent', () => {
      it('should return no badge', () => {
        const badge = new AlertSuppression(sentAlert).findBadge();

        expect(badge).toBeNull();
      });
    });
  });
});
