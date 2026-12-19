import { QuietPlace } from '../enums/quiet-place.enum';
import { QuietLocationSettings } from './quiet-location.types';

export const QUIET_PLACE_TELEMETRY_FIELDS: Record<QuietPlace, string> = {
  [QuietPlace.Favorite]: 'LocatedAtFavorite',
  [QuietPlace.Home]: 'LocatedAtHome',
  [QuietPlace.Work]: 'LocatedAtWork',
};

const QUIET_PLACE_SETTINGS: Record<QuietPlace, keyof QuietLocationSettings> = {
  [QuietPlace.Favorite]: 'quiet_at_favorites',
  [QuietPlace.Home]: 'quiet_at_home',
  [QuietPlace.Work]: 'quiet_at_work',
};

export const ALL_QUIET_PLACES: QuietPlace[] = Object.values(QuietPlace);

export const listQuietPlaces = (settings: QuietLocationSettings): QuietPlace[] =>
  ALL_QUIET_PLACES.filter((place) => settings[QUIET_PLACE_SETTINGS[place]]);
