jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Appearance: { setColorScheme: jest.fn() },
  Platform: { OS: 'ios' },
  useColorScheme: jest.fn(),
}));
jest.mock('../../core/theme-storage', () => ({
  getStoredThemeMode: jest.fn(() => Promise.resolve(null)),
  storeThemeMode: jest.fn(() => Promise.resolve()),
}));

import { Alert } from 'react-native';

import { lightColors } from '../../core/theme';
import { AlertEvent, AlertEventSeverity, AlertEventType, AlertSuppressionReason } from '../../features/alerts/domain/entities';
import {
  AlertFilter,
  confirmClearAlerts,
  countUnreadAlerts,
  filterAlerts,
  formatAlertDateTime,
  isAlertUnread,
  resolveAlertIcon,
  resolveAlertMessageKey,
  resolveAlertTitleKey,
  resolveAlertTone,
  resolveSelectedAlert,
} from './alerts.helpers';

const createAlert = (type: AlertEventType, severity: AlertEventSeverity): AlertEvent => ({
  created_at: '2026-06-10T12:00:00.000Z',
  id: `alert-${type}`,
  severity,
  type,
  vehicle_display_name: 'My Tesla',
  vin: 'VIN12345678901234',
});

describe('The resolveAlertTitleKey() function', () => {
  describe('When the alert is a break-in', () => {
    it('should return the break-in title key', () => {
      expect(resolveAlertTitleKey(createAlert(AlertEventType.BreakIn, AlertEventSeverity.Critical))).toBe(
        'alerts.event.break_in.title'
      );
    });
  });

  describe('When the alert is the vehicle alarm', () => {
    it('should return the alarm title key', () => {
      expect(resolveAlertTitleKey(createAlert(AlertEventType.Panic, AlertEventSeverity.Critical))).toBe('alerts.event.panic.title');
    });
  });

  describe('When the alert is a Sentry event', () => {
    it('should return the sentry title key', () => {
      expect(resolveAlertTitleKey(createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning))).toBe(
        'alerts.event.sentry.title'
      );
    });
  });
});

describe('The resolveAlertMessageKey() function', () => {
  describe('When the alert is a break-in', () => {
    it('should return the break-in message key', () => {
      expect(resolveAlertMessageKey(createAlert(AlertEventType.BreakIn, AlertEventSeverity.Critical))).toBe(
        'alerts.event.break_in.message'
      );
    });
  });

  describe('When the alert is a Sentry event', () => {
    it('should return the sentry message key', () => {
      expect(resolveAlertMessageKey(createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning))).toBe(
        'alerts.event.sentry.message'
      );
    });
  });
});

describe('The resolveAlertTone() function', () => {
  describe('When the alert is critical', () => {
    it('should use the destructive red with a contrasting icon', () => {
      expect(resolveAlertTone(createAlert(AlertEventType.BreakIn, AlertEventSeverity.Critical), lightColors)).toStrictEqual({
        background: lightColors.criticalFill,
        icon: lightColors.onCritical,
      });
    });
  });

  describe('When the alert is a warning', () => {
    it('should use the alert amber with a contrasting icon', () => {
      expect(resolveAlertTone(createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning), lightColors)).toStrictEqual({
        background: lightColors.warningFill,
        icon: lightColors.onWarning,
      });
    });
  });
});

describe('The resolveAlertIcon() function', () => {
  describe('When the alert is critical', () => {
    it('should return the warning triangle icon', () => {
      expect(resolveAlertIcon(createAlert(AlertEventType.BreakIn, AlertEventSeverity.Critical))).toBe(
        'exclamationmark.triangle.fill'
      );
    });
  });

  describe('When the alert is warning and not muted', () => {
    it('should return the bell badge icon', () => {
      expect(resolveAlertIcon(createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning))).toBe(
        'bell.badge.fill'
      );
    });
  });

  describe('When the alert is warning and muted', () => {
    it('should return the bell slash icon', () => {
      const mutedAlert = {
        ...createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning),
        suppression_reason: AlertSuppressionReason.Muted,
      };
      const icon = resolveAlertIcon(mutedAlert);

      expect(icon).toBe('bell.slash.fill');
    });
  });

  describe('When an older API only reports the muted flag', () => {
    it('should still return the bell slash icon', () => {
      const mutedAlert = { ...createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning), muted: true };
      const icon = resolveAlertIcon(mutedAlert);

      expect(icon).toBe('bell.slash.fill');
    });
  });
});

describe('The filterAlerts() function', () => {
  const criticalAlert = createAlert(AlertEventType.BreakIn, AlertEventSeverity.Critical);
  const warningAlert = createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning);

  describe('When the filter is critical', () => {
    it('should keep only critical alerts', () => {
      expect(filterAlerts([criticalAlert, warningAlert], AlertFilter.Critical)).toStrictEqual([criticalAlert]);
    });
  });

  describe('When the filter is warning', () => {
    it('should keep only warning alerts', () => {
      expect(filterAlerts([criticalAlert, warningAlert], AlertFilter.Warning)).toStrictEqual([warningAlert]);
    });
  });

  describe('When the filter is all', () => {
    it('should keep every alert', () => {
      expect(filterAlerts([criticalAlert, warningAlert], AlertFilter.All)).toStrictEqual([criticalAlert, warningAlert]);
    });
  });
});

describe('The isAlertUnread() function', () => {
  const alert = createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning);

  describe('When no seen date is stored yet', () => {
    it('should mark the alert as unread', () => {
      expect(isAlertUnread(alert, null)).toBe(true);
    });
  });

  describe('When the alert was created after the last seen date', () => {
    it('should mark the alert as unread', () => {
      expect(isAlertUnread(alert, '2026-06-09T12:00:00.000Z')).toBe(true);
    });
  });

  describe('When the alert was created before the last seen date', () => {
    it('should mark the alert as read', () => {
      expect(isAlertUnread(alert, '2026-06-11T12:00:00.000Z')).toBe(false);
    });
  });

  describe('When the alert was created exactly at the last seen date', () => {
    it('should mark the alert as read', () => {
      expect(isAlertUnread(alert, alert.created_at)).toBe(false);
    });
  });

  describe('When the alert was not sent because the car was at a quiet location', () => {
    it('should never mark the alert as unread', () => {
      const quietAlert = { ...alert, suppression_reason: AlertSuppressionReason.QuietLocation };
      const isUnread = isAlertUnread(quietAlert, null);

      expect(isUnread).toBe(false);
    });
  });

  describe('When the alert was not sent because the user muted alerts', () => {
    it('should still mark the alert as unread, so the user sees what happened meanwhile', () => {
      const mutedAlert = { ...alert, suppression_reason: AlertSuppressionReason.Muted };
      const isUnread = isAlertUnread(mutedAlert, null);

      expect(isUnread).toBe(true);
    });
  });
});

describe('The countUnreadAlerts() function', () => {
  describe('When some alerts are newer than the last seen date', () => {
    it('should count only the unread alerts', () => {
      const readAlert = { ...createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning), created_at: '2026-06-08T12:00:00.000Z' };
      const unreadAlert = createAlert(AlertEventType.BreakIn, AlertEventSeverity.Critical);

      expect(countUnreadAlerts([readAlert, unreadAlert], '2026-06-09T12:00:00.000Z')).toBe(1);
    });
  });

  describe('When an unread alert was not sent because the car was at a quiet location', () => {
    it('should not count it', () => {
      const quietAlert = {
        ...createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning),
        suppression_reason: AlertSuppressionReason.QuietLocation,
      };
      const unreadAlert = createAlert(AlertEventType.BreakIn, AlertEventSeverity.Critical);

      expect(countUnreadAlerts([quietAlert, unreadAlert], '2026-06-09T12:00:00.000Z')).toBe(1);
    });
  });
});

describe('The confirmClearAlerts() function', () => {
  const translate = (key: string) => key;
  let onConfirm: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    onConfirm = jest.fn();
    confirmClearAlerts(3, onConfirm, translate);
  });

  describe('When the confirmation dialog opens', () => {
    it('should not clear the alerts yet', () => {
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it('should show the confirmation title and message', () => {
      expect(Alert.alert).toHaveBeenCalledWith('alerts.clearConfirmTitle', 'alerts.clearConfirmMessage', expect.any(Array));
    });
  });

  describe('When the user confirms the deletion', () => {
    it('should clear the alerts', () => {
      const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as { onPress?: () => void; style?: string }[];
      buttons.find((button) => button.style === 'destructive')?.onPress?.();

      expect(onConfirm).toHaveBeenCalled();
    });
  });
});

describe('The formatAlertDateTime() function', () => {
  const createdAt = '2026-06-10T12:00:00.000Z';

  describe('When the app is in English', () => {
    it('should spell out the month and the year', () => {
      expect(formatAlertDateTime(createdAt, 'en')).toMatch(/June 10, 2026/);
    });
  });

  describe('When the app is in French', () => {
    it('should spell out the month and the year', () => {
      expect(formatAlertDateTime(createdAt, 'fr')).toMatch(/10 juin 2026/);
    });
  });
});

describe('The resolveSelectedAlert() function', () => {
  const sentryAlert = createAlert(AlertEventType.Sentry, AlertEventSeverity.Warning);
  const breakInAlert = createAlert(AlertEventType.BreakIn, AlertEventSeverity.Critical);

  describe('When the selected alert is in the list', () => {
    it('should return it', () => {
      expect(resolveSelectedAlert([sentryAlert, breakInAlert], breakInAlert.id)).toBe(breakInAlert);
    });
  });

  describe('When the selected alert is no longer in the list', () => {
    it('should fall back to the first alert', () => {
      expect(resolveSelectedAlert([sentryAlert, breakInAlert], 'alert-deleted')).toBe(sentryAlert);
    });
  });

  describe('When the list is empty', () => {
    it('should return null', () => {
      expect(resolveSelectedAlert([], null)).toBeNull();
    });
  });
});
