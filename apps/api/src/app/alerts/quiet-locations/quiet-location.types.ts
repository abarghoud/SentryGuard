import { QuietPlace } from '../enums/quiet-place.enum';

export interface QuietLocationSettings {
  quiet_at_favorites: boolean;
  quiet_at_home: boolean;
  quiet_at_work: boolean;
  quiet_includes_break_in: boolean;
}

export interface QuietLocationOwner extends QuietLocationSettings {
  userId: string;
}

export interface PlaceObservation {
  isPresent: boolean;
  place: QuietPlace;
}

export interface StoredPlaceFlag {
  isPresent: boolean | null;
  observedAt: Date;
  place: QuietPlace;
}

export interface DatedPlaceObservations {
  observations: PlaceObservation[];
  observedAt: Date;
}
