import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import { QuietLocationPreferences } from '../alerts/quiet-locations/quiet-location-preferences';
import { QuietLocationSettings } from '../alerts/quiet-locations/quiet-location.types';
import { ALL_QUIET_PLACES, QUIET_PLACE_TELEMETRY_FIELDS } from '../alerts/quiet-locations/quiet-place.config';
import { TelemetryFieldConfig, TelemetryFieldPatch } from './telemetry-config.types';

export class StreamedPlaces {
  private readonly places: QuietPlace[];

  constructor(owners: QuietLocationSettings[]) {
    const placesOfEveryOwner = owners.flatMap((owner) => new QuietLocationPreferences(owner).listPlaces());

    this.places = ALL_QUIET_PLACES.filter((place) => placesOfEveryOwner.includes(place));
  }

  public listUnstreamed(): QuietPlace[] {
    return ALL_QUIET_PLACES.filter((place) => !this.places.includes(place));
  }

  public toFieldPatch(fieldConfig: TelemetryFieldConfig): TelemetryFieldPatch {
    const fieldsToDelete = this.listUnstreamed().map((place) => QUIET_PLACE_TELEMETRY_FIELDS[place]);
    const fieldsToUpsert: Record<string, TelemetryFieldConfig> = {};

    for (const place of this.places) {
      const telemetryField = QUIET_PLACE_TELEMETRY_FIELDS[place];

      fieldsToUpsert[telemetryField] = fieldConfig;
    }

    return { fieldsToDelete, fieldsToUpsert };
  }
}
