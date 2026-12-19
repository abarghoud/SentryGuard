import { AlertEventType } from '../../../entities/alert-event.entity';
import { AlertSuppressionReason } from '../enums/alert-suppression-reason.enum';
import { QuietPlace } from '../enums/quiet-place.enum';
import { QuietLocationSettings } from './quiet-location.types';
import { listQuietPlaces } from './quiet-place.util';

const isPausable = (settings: QuietLocationSettings, alertType: AlertEventType): boolean =>
  alertType === AlertEventType.Sentry || (alertType === AlertEventType.BreakIn && settings.quiet_includes_break_in);

export const isQuietLocationApplicable = (settings: QuietLocationSettings, alertType: AlertEventType): boolean =>
  listQuietPlaces(settings).length > 0 && isPausable(settings, alertType);

export const resolveQuietLocationSuppression = (
  settings: QuietLocationSettings,
  presentPlaces: QuietPlace[],
  alertType: AlertEventType
): AlertSuppressionReason | null => {
  const isAtQuietPlace = listQuietPlaces(settings).some((place) => presentPlaces.includes(place));

  return isAtQuietPlace && isQuietLocationApplicable(settings, alertType) ? AlertSuppressionReason.QuietLocation : null;
};
