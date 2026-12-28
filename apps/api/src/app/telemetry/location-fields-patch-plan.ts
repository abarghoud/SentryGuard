import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import { QuietLocationSettings } from '../alerts/quiet-locations/quiet-location.types';
import { ALL_QUIET_PLACES, QUIET_PLACE_TELEMETRY_FIELDS } from '../alerts/quiet-locations/quiet-place.config';
import { StreamedPlaces } from './streamed-places';
import { TelemetryFieldConfig, TelemetryFieldPatch } from './telemetry-config.types';

export class LocationFieldsPatchPlan {
  private readonly hasNothingToPush: boolean;
  private readonly isMonitoringStarting: boolean;
  private readonly streamedPlaces: StreamedPlaces;

  constructor(
    currentFields: string[],
    private readonly requestedPatch: TelemetryFieldPatch,
    owners: QuietLocationSettings[],
    private readonly locationFieldConfig: TelemetryFieldConfig
  ) {
    const wasMonitored = this.hasMonitoringField(currentFields);
    const isMonitoredAfterwards = this.hasMonitoringField(this.listFieldsAfterRequest(currentFields));

    this.streamedPlaces = new StreamedPlaces(isMonitoredAfterwards ? owners : []);
    this.isMonitoringStarting = !wasMonitored && isMonitoredAfterwards;
    this.hasNothingToPush = currentFields.length === 0 && !isMonitoredAfterwards;
  }

  public isNoop(): boolean {
    return this.hasNothingToPush;
  }

  public buildPatch(): TelemetryFieldPatch {
    const locationPatch = this.streamedPlaces.toFieldPatch(this.locationFieldConfig);

    return {
      fieldsToDelete: [...this.requestedPatch.fieldsToDelete, ...locationPatch.fieldsToDelete],
      fieldsToUpsert: { ...this.requestedPatch.fieldsToUpsert, ...locationPatch.fieldsToUpsert },
    };
  }

  public isAppliedIn(streamedFields: string[]): boolean {
    const { fieldsToDelete, fieldsToUpsert } = this.buildPatch();
    const hasEveryRequestedField = Object.keys(fieldsToUpsert).every((field) => streamedFields.includes(field));
    const hasNoDeletedField = fieldsToDelete.every((field) => !streamedFields.includes(field));

    return hasEveryRequestedField && hasNoDeletedField;
  }

  public listPlacesToForget(): QuietPlace[] {
    return this.isMonitoringStarting ? ALL_QUIET_PLACES : this.streamedPlaces.listUnstreamed();
  }

  private listFieldsAfterRequest(currentFields: string[]): string[] {
    const requestedFields = Object.keys(this.requestedPatch.fieldsToUpsert);
    const fields = [...currentFields, ...requestedFields];

    return fields.filter((field) => !this.requestedPatch.fieldsToDelete.includes(field));
  }

  private hasMonitoringField(fields: string[]): boolean {
    const locationFields = Object.values(QUIET_PLACE_TELEMETRY_FIELDS);

    return fields.some((field) => !locationFields.includes(field));
  }
}
