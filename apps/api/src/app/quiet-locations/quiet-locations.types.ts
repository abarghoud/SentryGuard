import { QuietLocationSettings } from '../alerts/quiet-locations/quiet-location.types';

export interface UpdateQuietLocationsResult extends QuietLocationSettings {
  success: boolean;
}
