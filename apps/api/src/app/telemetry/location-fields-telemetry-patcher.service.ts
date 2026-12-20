import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { QUIET_LOCATION_RESEND_INTERVAL_SECONDS } from '../../config/quiet-location.config';
import { SENTRY_MODE_INTERVAL_SECONDS } from '../../config/telemetry-interval.config';
import { Vehicle } from '../../entities/vehicle.entity';
import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import { QuietLocationOwner } from '../alerts/quiet-locations/quiet-location.types';
import { ALL_QUIET_PLACES } from '../alerts/quiet-locations/quiet-place.config';
import { VehicleLocationTracker } from '../alerts/quiet-locations/vehicle-location-tracker.service';
import { StreamedPlaces } from './streamed-places';
import { TelemetryConfigService } from './telemetry-config.service';
import { ConfigureTelemetryResult, LocationAwareTelemetryPatch, TelemetryFieldConfig } from './telemetry-config.types';

@Injectable()
export class LocationFieldsTelemetryPatcher {
  constructor(
    private readonly telemetryConfigService: TelemetryConfigService,
    private readonly vehicleLocationTracker: VehicleLocationTracker,
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>
  ) {}

  public async patch(request: LocationAwareTelemetryPatch): Promise<ConfigureTelemetryResult | null> {
    const streamedPlaces = await this.findStreamedPlaces(request);
    const locationFieldConfig = this.buildLocationFieldConfig();
    const locationPatch = streamedPlaces.toFieldPatch(locationFieldConfig);
    const fieldsToUpsert = { ...request.fieldsToUpsert, ...locationPatch.fieldsToUpsert };
    const fieldsToDelete = [...request.fieldsToDelete, ...locationPatch.fieldsToDelete];
    const result = await this.telemetryConfigService.patchTelemetryConfig(request.vin, request.userId, fieldsToUpsert, fieldsToDelete);

    if (result?.success) {
      const placesToForget = this.listPlacesToForget(request, streamedPlaces);

      await this.vehicleLocationTracker.forget(request.vin, placesToForget);
    }

    return result;
  }

  private listPlacesToForget(request: LocationAwareTelemetryPatch, streamedPlaces: StreamedPlaces): QuietPlace[] {
    const isMonitoringStarting = Object.keys(request.fieldsToUpsert).length > 0;

    return isMonitoringStarting ? ALL_QUIET_PLACES : streamedPlaces.listUnstreamed();
  }

  private async findStreamedPlaces(request: LocationAwareTelemetryPatch): Promise<StreamedPlaces> {
    if (!request.hasMonitoring) {
      return new StreamedPlaces([]);
    }

    const owners: QuietLocationOwner[] = await this.vehicleRepository.find({
      select: { quiet_at_favorites: true, quiet_at_home: true, quiet_at_work: true, quiet_includes_break_in: true, userId: true },
      where: { vin: request.vin },
    });
    const ownersWithPendingSettings = this.applyPendingOwner(owners, request.pendingOwner);

    return new StreamedPlaces(ownersWithPendingSettings);
  }

  private applyPendingOwner(owners: QuietLocationOwner[], pendingOwner: QuietLocationOwner | undefined): QuietLocationOwner[] {
    if (!pendingOwner) {
      return owners;
    }

    const otherOwners = owners.filter((owner) => owner.userId !== pendingOwner.userId);

    return [...otherOwners, pendingOwner];
  }

  private buildLocationFieldConfig(): TelemetryFieldConfig {
    return {
      interval_seconds: SENTRY_MODE_INTERVAL_SECONDS,
      resend_interval_seconds: QUIET_LOCATION_RESEND_INTERVAL_SECONDS,
    };
  }
}
