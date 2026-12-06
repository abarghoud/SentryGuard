import i18n from '../../i18n';
import { resolveVehicleLabel } from '../../common/utils/vehicle-label.util';
import { describeCounterMeasures } from '../alerts/common/counter-measure-description.util';
import { describeLateDelivery } from '../alerts/common/late-delivery-notice.util';
import { describeLateSentrySummary } from '../alerts/common/late-sentry-summary-text.util';
import { CounterMeasure } from '../alerts/enums/counter-measure.enum';
import { LateSentrySummary } from '../alerts/sentry/late-sentry-summary.types';
import { TelegramAlertInfo } from './telegram.types';

export function formatSentryAlertMessage({ detectedAt, display_name, vin }: TelegramAlertInfo, lng: 'en' | 'fr'): string {
  const message = `
🚨 <b>${i18n.t('TESLA SENTRY ALERT', { lng })}</b> 🚨

🚗 <b>${i18n.t('Vehicle', { lng })}:</b> ${resolveVehicleLabel(display_name, vin)}

<i>${i18n.t('Sentry Mode activated - Check your vehicle!', { lng })}</i>
  `.trim();

  return appendLateDeliveryNotice(message, detectedAt, lng);
}

export function formatBreakInAlertMessage({ detectedAt, display_name, vin }: TelegramAlertInfo, lng: 'en' | 'fr'): string {
  const message = `
🚨 <b>${i18n.t('TESLA BREAK-IN ALERT', { lng })}</b> 🚨

🚗 <b>${i18n.t('Vehicle', { lng })}:</b> ${resolveVehicleLabel(display_name, vin)}

<i>${i18n.t('Break-in attempt detected. Check your vehicle immediately!', { lng })}</i>
  `.trim();

  return appendLateDeliveryNotice(message, detectedAt, lng);
}

export function formatPanicAlertMessage({ detectedAt, display_name, vin }: TelegramAlertInfo, lng: 'en' | 'fr'): string {
  const message = `
🚨 <b>${i18n.t('TESLA ALARM TRIGGERED', { lng })}</b> 🚨

🚗 <b>${i18n.t('Vehicle', { lng })}:</b> ${resolveVehicleLabel(display_name, vin)}

<i>${i18n.t('The vehicle alarm went off. Check your vehicle immediately!', { lng })}</i>
  `.trim();

  return appendLateDeliveryNotice(message, detectedAt, lng);
}

export function formatCounterMeasureMessage(
  { display_name, vin }: { vin: string, display_name?: string },
  lng: 'en' | 'fr',
  counterMeasures: CounterMeasure[]
): string {
  return `
🛡️ <b>${i18n.t('RESPONSE TRIGGERED', { lng })}</b>

🚗 <b>${i18n.t('Vehicle', { lng })}:</b> ${resolveVehicleLabel(display_name, vin)}

<i>${describeCounterMeasures(counterMeasures, lng)}</i>
  `.trim();
}

export function formatLateSentrySummaryMessage(summary: LateSentrySummary, displayName: string | undefined, lng: 'en' | 'fr'): string {
  return `
🕓 <b>${i18n.t('SENTRY EVENTS RECEIVED LATE', { lng })}</b>

🚗 <b>${i18n.t('Vehicle', { lng })}:</b> ${resolveVehicleLabel(displayName, summary.vin)}

<i>${describeLateSentrySummary(summary, lng)}</i>
  `.trim();
}

function appendLateDeliveryNotice(message: string, detectedAt: Date | undefined, lng: 'en' | 'fr'): string {
  const lateDeliveryNotice = describeLateDelivery(detectedAt, lng);
  return lateDeliveryNotice ? `${message}\n\n⏱️ <b>${lateDeliveryNotice}</b>` : message;
}
