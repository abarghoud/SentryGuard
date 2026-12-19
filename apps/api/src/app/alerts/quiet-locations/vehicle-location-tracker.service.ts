import { Inject, Injectable, Logger } from '@nestjs/common';

import { CaughtError } from '../../../common/utils/caught-error';
import { QUIET_LOCATION_MAX_AGE_MS } from '../../../config/quiet-location.config';
import { TelemetryEventHandler } from '../../telemetry/interfaces/telemetry-event-handler.interface';
import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { QuietPlace } from '../enums/quiet-place.enum';
import type { VehicleLocationFlagRepositoryRequirements } from '../interfaces/vehicle-location-flag-repository.requirements';
import { vehicleLocationFlagRepositoryRequirementsSymbol } from '../interfaces/vehicle-location-flag-repository.requirements';
import { StoredPlaceFlag } from './quiet-location.types';
import { extractPlaceObservations, resolvePresentPlaces } from './vehicle-location.util';

@Injectable()
export class VehicleLocationTracker implements TelemetryEventHandler {
  private readonly logger = new Logger(VehicleLocationTracker.name);

  constructor(
    @Inject(vehicleLocationFlagRepositoryRequirementsSymbol)
    private readonly flagRepository: VehicleLocationFlagRepositoryRequirements
  ) {}

  public async handle(telemetryMessage: TelemetryMessage): Promise<void> {
    const observedAt = new Date(telemetryMessage.createdAt);

    try {
      for (const observation of extractPlaceObservations(telemetryMessage)) {
        await this.flagRepository.record(telemetryMessage.vin, observation, observedAt);
      }
    } catch (error) {
      this.logger.warn(`[QUIET_LOCATION] Failed to store the location of VIN ${telemetryMessage.vin}: ${new CaughtError(error).describe()}`);
    }
  }

  public async findPresentPlaces(telemetryMessage: TelemetryMessage): Promise<QuietPlace[]> {
    const current = { observations: extractPlaceObservations(telemetryMessage), observedAt: new Date(telemetryMessage.createdAt) };

    return resolvePresentPlaces(await this.findStoredFlags(telemetryMessage.vin), current, QUIET_LOCATION_MAX_AGE_MS);
  }

  public async forget(vin: string, places: QuietPlace[]): Promise<void> {
    if (places.length === 0) {
      return;
    }

    try {
      await this.flagRepository.forget(vin, places);
    } catch (error) {
      this.logger.error(`[QUIET_LOCATION] Failed to forget ${places.join(', ')} for VIN ${vin}: ${new CaughtError(error).describe()}`);
    }
  }

  private async findStoredFlags(vin: string): Promise<StoredPlaceFlag[]> {
    try {
      return await this.flagRepository.findByVin(vin);
    } catch (error) {
      this.logger.warn(`[QUIET_LOCATION] Failed to read the location of VIN ${vin}: ${new CaughtError(error).describe()}`);
      return [];
    }
  }
}
