import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { QuietPlace } from '../enums/quiet-place.enum';
import { PlaceObservation } from './quiet-location.types';
import { ALL_QUIET_PLACES, QUIET_PLACE_TELEMETRY_FIELDS } from './quiet-place.config';

export class PlaceObservations {
  private readonly observations: PlaceObservation[];

  public readonly observedAt: Date;

  constructor(telemetryMessage: TelemetryMessage) {
    this.observedAt = new Date(telemetryMessage.createdAt);
    this.observations = this.readObservations(telemetryMessage);
  }

  public list(): PlaceObservation[] {
    return [...this.observations];
  }

  public findPresence(place: QuietPlace): boolean | null {
    const observation = this.observations.find((candidate) => candidate.place === place);

    return observation ? observation.isPresent : null;
  }

  private readObservations(telemetryMessage: TelemetryMessage): PlaceObservation[] {
    const observations: PlaceObservation[] = [];

    for (const place of ALL_QUIET_PLACES) {
      const telemetryField = QUIET_PLACE_TELEMETRY_FIELDS[place];
      const isPresent = telemetryMessage.getBooleanValue(telemetryField);

      if (isPresent !== null) {
        observations.push({ isPresent, place });
      }
    }

    return observations;
  }
}
