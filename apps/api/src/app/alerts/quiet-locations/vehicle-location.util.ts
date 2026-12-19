import { QuietPlace } from '../enums/quiet-place.enum';
import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { DatedPlaceObservations, PlaceObservation, StoredPlaceFlag } from './quiet-location.types';
import { ALL_QUIET_PLACES, QUIET_PLACE_TELEMETRY_FIELDS } from './quiet-place.util';

export const extractPlaceObservations = (telemetryMessage: TelemetryMessage): PlaceObservation[] =>
  ALL_QUIET_PLACES.flatMap((place) => {
    const isPresent = telemetryMessage.getBooleanValue(QUIET_PLACE_TELEMETRY_FIELDS[place]);

    return isPresent === null ? [] : [{ isPresent, place }];
  });

const resolveStoredPresence = (stored: StoredPlaceFlag | undefined, referenceTime: number, maxAgeMs: number): boolean | null => {
  if (!stored) {
    return null;
  }

  const ageMs = referenceTime - stored.observedAt.getTime();

  return ageMs >= 0 && ageMs <= maxAgeMs ? stored.isPresent : null;
};

const resolvePresence = (place: QuietPlace, storedFlags: StoredPlaceFlag[], current: DatedPlaceObservations, maxAgeMs: number): boolean | null => {
  const observation = current.observations.find((candidate) => candidate.place === place);

  return observation
    ? observation.isPresent
    : resolveStoredPresence(storedFlags.find((flag) => flag.place === place), current.observedAt.getTime(), maxAgeMs);
};

export const resolvePresentPlaces = (storedFlags: StoredPlaceFlag[], current: DatedPlaceObservations, maxAgeMs: number): QuietPlace[] =>
  ALL_QUIET_PLACES.filter((place) => resolvePresence(place, storedFlags, current, maxAgeMs) === true);
