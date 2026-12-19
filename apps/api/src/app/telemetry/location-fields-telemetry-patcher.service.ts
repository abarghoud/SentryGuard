import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { QUIET_LOCATION_RESEND_INTERVAL_SECONDS } from '../../config/quiet-location.config';
import { Vehicle } from '../../entities/vehicle.entity';
import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import { QuietLocationOwner } from '../alerts/quiet-locations/quiet-location.types';
import { ALL_QUIET_PLACES } from '../alerts/quiet-locations/quiet-place.util';
import { VehicleLocationTracker } from '../alerts/quiet-locations/vehicle-location-tracker.service';
import { buildLocationFieldPatch, listStreamedPlaces, listUnstreamedPlaces } from './location-telemetry-fields.util';
import { resolveSentryModeIntervalSeconds } from './telemetry-interval.util';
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
    const streamedPlaces = request.hasMonitoring ? await this.findStreamedPlaces(request) : [];
    const locationPatch = buildLocationFieldPatch(streamedPlaces, this.buildLocationFieldConfig());
    const result = await this.telemetryConfigService.patchTelemetryConfig(
      request.vin,
      request.userId,
      { ...request.fieldsToUpsert, ...locationPatch.fieldsToUpsert },
      [...request.fieldsToDelete, ...locationPatch.fieldsToDelete]
    );

    if (result?.success) {
      await this.vehicleLocationTracker.forget(request.vin, this.listPlacesToForget(request, streamedPlaces));
    }

    return result;
  }

  private listPlacesToForget(request: LocationAwareTelemetryPatch, streamedPlaces: QuietPlace[]): QuietPlace[] {
    const isMonitoringStarting = Object.keys(request.fieldsToUpsert).length > 0;

    return isMonitoringStarting ? ALL_QUIET_PLACES : listUnstreamedPlaces(streamedPlaces);
  }

  private async findStreamedPlaces(request: LocationAwareTelemetryPatch): Promise<QuietPlace[]> {
    const owners: QuietLocationOwner[] = await this.vehicleRepository.find({
      select: { quiet_at_favorites: true, quiet_at_home: true, quiet_at_work: true, quiet_includes_break_in: true, userId: true },
      where: { vin: request.vin },
    });
    const { pendingOwner } = request;

    return listStreamedPlaces(pendingOwner ? [...owners.filter((owner) => owner.userId !== pendingOwner.userId), pendingOwner] : owners);
  }

  private buildLocationFieldConfig(): TelemetryFieldConfig {
    return { interval_seconds: resolveSentryModeIntervalSeconds(), resend_interval_seconds: QUIET_LOCATION_RESEND_INTERVAL_SECONDS };
  }
}
