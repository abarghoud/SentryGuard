import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import { QuietLocationSettings } from '../alerts/quiet-locations/quiet-location.types';
import { ALL_QUIET_PLACES, listQuietPlaces, QUIET_PLACE_TELEMETRY_FIELDS } from '../alerts/quiet-locations/quiet-place.util';
import { TelemetryFieldConfig, TelemetryFieldPatch } from './telemetry-config.types';

export const listStreamedPlaces = (owners: QuietLocationSettings[]): QuietPlace[] =>
  ALL_QUIET_PLACES.filter((place) => owners.some((owner) => listQuietPlaces(owner).includes(place)));

export const listUnstreamedPlaces = (streamedPlaces: QuietPlace[]): QuietPlace[] =>
  ALL_QUIET_PLACES.filter((place) => !streamedPlaces.includes(place));

export const buildLocationFieldPatch = (streamedPlaces: QuietPlace[], fieldConfig: TelemetryFieldConfig): TelemetryFieldPatch => ({
  fieldsToDelete: listUnstreamedPlaces(streamedPlaces).map((place) => QUIET_PLACE_TELEMETRY_FIELDS[place]),
  fieldsToUpsert: Object.fromEntries(streamedPlaces.map((place) => [QUIET_PLACE_TELEMETRY_FIELDS[place], fieldConfig])),
});
