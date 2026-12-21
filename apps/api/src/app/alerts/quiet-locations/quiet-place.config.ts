import { QuietPlace } from '../enums/quiet-place.enum';

export const ALL_QUIET_PLACES: QuietPlace[] = Object.values(QuietPlace);

export const QUIET_PLACE_TELEMETRY_FIELDS: Record<QuietPlace, string> = {
  [QuietPlace.Favorite]: 'LocatedAtFavorite',
  [QuietPlace.Home]: 'LocatedAtHome',
  [QuietPlace.Work]: 'LocatedAtWork',
};
