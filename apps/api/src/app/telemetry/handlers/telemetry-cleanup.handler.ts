import { Inject, Injectable, Logger } from '@nestjs/common';

import { CaughtError } from '../../../common/utils/caught-error';
import type { VehicleLocationFlagRepositoryRequirements } from '../../alerts/interfaces/vehicle-location-flag-repository.requirements';
import { vehicleLocationFlagRepositoryRequirementsSymbol } from '../../alerts/interfaces/vehicle-location-flag-repository.requirements';
import type { VehicleOwnerRepositoryRequirements } from '../../alerts/interfaces/vehicle-owner-repository.requirements';
import { vehicleOwnerRepositoryRequirementsSymbol } from '../../alerts/interfaces/vehicle-owner-repository.requirements';
import type {
  ConsentRevokedHandler,
  ConsentRevokedEvent,
} from '../../consent/interfaces/consent-revoked-handler.interface';
import { TelemetryConfigService } from '../telemetry-config.service';

@Injectable()
export class TelemetryCleanupHandler implements ConsentRevokedHandler {
  private readonly logger = new Logger(TelemetryCleanupHandler.name);

  constructor(
    private readonly telemetryConfigService: TelemetryConfigService,
    @Inject(vehicleLocationFlagRepositoryRequirementsSymbol)
    private readonly vehicleLocationFlagRepository: VehicleLocationFlagRepositoryRequirements,
    @Inject(vehicleOwnerRepositoryRequirementsSymbol)
    private readonly vehicleOwnerRepository: VehicleOwnerRepositoryRequirements
  ) {}

  public async handleConsentRevoked(event: ConsentRevokedEvent): Promise<void> {
    this.logger.log(
      `Handling consent revoked event for user ${event.userId} with ${event.vehicleVins.length} vehicle(s)`
    );

    const deletions = event.vehicleVins.map((vin) => this.deleteTelemetryConfig(vin));

    await Promise.allSettled(deletions);

    this.logger.log(`Finished processing consent revoked event for user ${event.userId}`);
  }

  public async handleAccountDeleted(event: ConsentRevokedEvent): Promise<void> {
    const purges = event.vehicleVins.map((vin) => this.purgeLocationFlagsIfUnowned(vin));

    await Promise.allSettled(purges);
  }

  private async deleteTelemetryConfig(vin: string): Promise<void> {
    try {
      await this.reportTelemetryDeletion(vin);
    } catch (error) {
      this.logCleanupError('telemetry config', vin, error);
    }
  }

  private async reportTelemetryDeletion(vin: string): Promise<void> {
    const result = await this.telemetryConfigService.deleteTelemetryConfigWithPartnerToken(vin);

    if (result.success) {
      this.logger.log(`Successfully deleted telemetry config for vehicle ${vin}`);
      return;
    }

    this.logger.warn(`Failed to delete telemetry config for vehicle ${vin}: ${result.message}`);
  }

  private async purgeLocationFlagsIfUnowned(vin: string): Promise<void> {
    try {
      await this.deleteFlagsWhenUnowned(vin);
    } catch (error) {
      this.logCleanupError('location flags', vin, error);
    }
  }

  private async deleteFlagsWhenUnowned(vin: string): Promise<void> {
    const owners = await this.vehicleOwnerRepository.findOwnersByVin(vin);
    const hasOwnerLeft = owners.length > 0;

    if (hasOwnerLeft) {
      return;
    }

    await this.vehicleLocationFlagRepository.deleteByVin(vin);
  }

  private logCleanupError(subject: string, vin: string, error: unknown): void {
    const reason = new CaughtError(error).describe();

    this.logger.error(`Error deleting ${subject} for vehicle ${vin}: ${reason}`);
  }
}
