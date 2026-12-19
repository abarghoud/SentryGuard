import { QuietLocationSettings } from '../alerts/quiet-locations/quiet-location.types';

export interface UpdateQuietLocationsResult extends Partial<QuietLocationSettings> {
  success: boolean;
}
