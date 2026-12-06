import { AlertEventType } from '../../entities/alert-event.entity';
import i18n from '../../i18n';
import { describeCounterMeasures } from '../alerts/common/counter-measure-description.util';
import { describeLateDelivery } from '../alerts/common/late-delivery-notice.util';
import { describeLateSentrySummary } from '../alerts/common/late-sentry-summary-text.util';
import {
  PushAlertContent,
  PushAlertContext,
  PushCounterMeasureContext,
  PushLateSentrySummaryContext,
} from './notifications.types';

interface AlertPushTextKeys {
  bodyKey: string;
  titleKey: string;
}

const alertPushTextKeysByType: Record<AlertEventType, AlertPushTextKeys> = {
  [AlertEventType.BreakIn]: { bodyKey: 'A break-in attempt was detected.', titleKey: 'Intrusion alert' },
  [AlertEventType.Panic]: { bodyKey: 'The vehicle alarm went off.', titleKey: 'Alarm triggered' },
  [AlertEventType.Sentry]: { bodyKey: 'A Sentry event was detected.', titleKey: 'Sentry alert' },
};

export function resolveAlertPushTexts({ detectedAt, type, userLanguage: lng, vehicleName }: PushAlertContext): PushAlertContent {
  const { bodyKey, titleKey } = alertPushTextKeysByType[type];
  const lateDeliveryNotice = describeLateDelivery(detectedAt, lng);
  const body = i18n.t(bodyKey, { lng });

  return {
    body: lateDeliveryNotice ? `${body}\n${lateDeliveryNotice}` : body,
    title: i18n.t(titleKey, { context: vehicleName ? 'withVehicle' : undefined, lng, vehicleName }),
  };
}

export function resolveCounterMeasurePushTexts({ counterMeasures, userLanguage, vehicleName }: PushCounterMeasureContext): PushAlertContent {
  return {
    body: describeCounterMeasures(counterMeasures, userLanguage),
    title: i18n.t('Response triggered', { context: 'withVehicle', lng: userLanguage, vehicleName }),
  };
}

export function resolveLateSentrySummaryPushTexts({ summary, userLanguage, vehicleName }: PushLateSentrySummaryContext): PushAlertContent {
  return {
    body: describeLateSentrySummary(summary, userLanguage),
    title: i18n.t('Sentry events received late', { context: 'withVehicle', lng: userLanguage, vehicleName }),
  };
}
