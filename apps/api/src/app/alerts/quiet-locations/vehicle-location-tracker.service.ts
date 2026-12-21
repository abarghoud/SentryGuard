import { Inject, Injectable, Logger } from '@nestjs/common';

import { CaughtError } from '../../../common/utils/caught-error';
import { SENTRY_ALERT_MAX_EVENT_AGE_MS } from '../../../config/late-sentry-summary.config';
import { QUIET_LOCATION_MAX_AGE_MS } from '../../../config/quiet-location.config';
import { TelemetryEventHandler } from '../../telemetry/interfaces/telemetry-event-handler.interface';
import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { QuietPlace } from '../enums/quiet-place.enum';
import type { VehicleLocationFlagRepositoryRequirements } from '../interfaces/vehicle-location-flag-repository.requirements';
import { vehicleLocationFlagRepositoryRequirementsSymbol } from '../interfaces/vehicle-location-flag-repository.requirements';
import { PlaceObservations } from './place-observations';
import { FlagFreshness, StoredPlaceFlag } from './quiet-location.types';
import { VehiclePlacePresence } from './vehicle-place-presence';

const FLAG_FRESHNESS: FlagFreshness = {
  lateFlagToleranceMs: SENTRY_ALERT_MAX_EVENT_AGE_MS,
  maxFlagAgeMs: QUIET_LOCATION_MAX_AGE_MS,
};

@Injectable()
export class VehicleLocationTracker implements TelemetryEventHandler {
  private readonly logger = new Logger(VehicleLocationTracker.name);

  constructor(
    @Inject(vehicleLocationFlagRepositoryRequirementsSymbol)
    private readonly flagRepository: VehicleLocationFlagRepositoryRequirements
  ) {}

  public async handle(telemetryMessage: TelemetryMessage): Promise<void> {
    const observations = new PlaceObservations(telemetryMessage);

    try {
      for (const observation of observations.list()) {
        await this.flagRepository.record(telemetryMessage.vin, observation, observations.observedAt);
      }
    } catch (error) {
      const reason = new CaughtError(error).describe();

      this.logger.warn(`[QUIET_LOCATION] Failed to store the location of VIN ${telemetryMessage.vin}: ${reason}`);
    }
  }

  public async findPresentPlaces(telemetryMessage: TelemetryMessage): Promise<QuietPlace[]> {
    const observations = new PlaceObservations(telemetryMessage);
    const storedFlags = await this.findStoredFlags(telemetryMessage.vin);
    const presence = new VehiclePlacePresence(storedFlags, observations, FLAG_FRESHNESS);

    return presence.listPresentPlaces();
  }

  public async forget(vin: string, places: QuietPlace[]): Promise<void> {
    if (places.length === 0) {
      return;
    }

    try {
      await this.flagRepository.forget(vin, places);
    } catch (error) {
      const reason = new CaughtError(error).describe();
      const placeNames = places.join(', ');

      this.logger.error(`[QUIET_LOCATION] Failed to forget ${placeNames} for VIN ${vin}: ${reason}`);
    }
  }

  private async findStoredFlags(vin: string): Promise<StoredPlaceFlag[]> {
    try {
      return await this.flagRepository.findByVin(vin);
    } catch (error) {
      const reason = new CaughtError(error).describe();

      this.logger.warn(`[QUIET_LOCATION] Failed to read the location of VIN ${vin}: ${reason}`);
      return [];
    }
  }
}
