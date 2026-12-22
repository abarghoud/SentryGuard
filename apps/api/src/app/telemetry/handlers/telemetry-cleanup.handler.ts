import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';

import { Vehicle } from '../../../entities/vehicle.entity';
import type { VehicleLocationFlagRepositoryRequirements } from '../../alerts/interfaces/vehicle-location-flag-repository.requirements';
import { vehicleLocationFlagRepositoryRequirementsSymbol } from '../../alerts/interfaces/vehicle-location-flag-repository.requirements';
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
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>,
    @Inject(vehicleLocationFlagRepositoryRequirementsSymbol)
    private readonly vehicleLocationFlagRepository: VehicleLocationFlagRepositoryRequirements
  ) {}

  public async handleConsentRevoked(event: ConsentRevokedEvent): Promise<void> {
    this.logger.log(
      `Handling consent revoked event for user ${event.userId} with ${event.vehicleVins.length} vehicle(s)`
    );

    const cleanupTasks = event.vehicleVins.map((vin) => this.cleanupVehicle(event.userId, vin));

    await Promise.allSettled(cleanupTasks);

    this.logger.log(`Finished processing consent revoked event for user ${event.userId}`);
  }

  private async cleanupVehicle(userId: string, vin: string): Promise<void> {
    await this.deleteTelemetryConfig(vin);
    await this.purgeLocationFlagsIfUnowned(userId, vin);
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

  private async purgeLocationFlagsIfUnowned(userId: string, vin: string): Promise<void> {
    try {
      await this.deleteFlagsWhenUnowned(userId, vin);
    } catch (error) {
      this.logCleanupError('location flags', vin, error);
    }
  }

  private async deleteFlagsWhenUnowned(userId: string, vin: string): Promise<void> {
    if (await this.hasOtherOwner(userId, vin)) {
      return;
    }

    await this.vehicleLocationFlagRepository.deleteByVin(vin);
  }

  private async hasOtherOwner(userId: string, vin: string): Promise<boolean> {
    return await this.vehicleRepository.existsBy({ userId: Not(userId), vin });
  }

  private logCleanupError(subject: string, vin: string, error: unknown): void {
    this.logger.error(
      `Error deleting ${subject} for vehicle ${vin}:`,
      error instanceof Error ? error.message : String(error)
    );
  }
}
