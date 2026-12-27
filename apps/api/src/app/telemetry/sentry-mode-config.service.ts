import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { SENTRY_MODE_INTERVAL_SECONDS } from '../../config/telemetry-interval.config';
import { Vehicle } from '../../entities/vehicle.entity';
import { GENERIC_ERROR_MESSAGES, SUCCESS_MESSAGES } from './telemetry-config.constants';
import { TelemetryConfigService } from './telemetry-config.service';
import { ConfigureTelemetryResult, DeleteTelemetryConfigResponse } from './telemetry-config.types';
import { LocationFieldsTelemetryPatcher } from './location-fields-telemetry-patcher.service';

const SENTRY_MODE_FIELD = 'SentryMode';

@Injectable()
export class SentryModeConfigService {
  constructor(
    private readonly telemetryConfigService: TelemetryConfigService,
    private readonly locationFieldsTelemetryPatcher: LocationFieldsTelemetryPatcher,
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>
  ) {}

  public async configureTelemetry(vin: string, userId: string): Promise<ConfigureTelemetryResult | null> {
    await this.assertVehicleOwnership(userId, vin);
    const result = await this.addSentryModeField(vin, userId);

    if (result?.success) {
      await this.telemetryConfigService.updateVehicleTelemetryStatus(userId, vin, true);
    }

    return result;
  }

  public async removeTelemetry(vin: string, userId: string): Promise<DeleteTelemetryConfigResponse> {
    await this.assertVehicleOwnership(userId, vin);
    const result = await this.removeSentryModeField(vin, userId);

    if (!result?.success) {
      return { message: GENERIC_ERROR_MESSAGES.ERROR_DELETING_TELEMETRY, success: false };
    }

    await this.telemetryConfigService.updateVehicleTelemetryStatus(userId, vin, false);

    return { message: SUCCESS_MESSAGES.CONFIG_DELETED_SUCCESSFULLY, success: true };
  }

  private async addSentryModeField(vin: string, userId: string): Promise<ConfigureTelemetryResult | null> {
    return await this.locationFieldsTelemetryPatcher.patch({
      fieldsToDelete: [],
      fieldsToUpsert: { [SENTRY_MODE_FIELD]: { interval_seconds: SENTRY_MODE_INTERVAL_SECONDS } },
      userId,
      vin,
    });
  }

  private async removeSentryModeField(vin: string, userId: string): Promise<ConfigureTelemetryResult | null> {
    return await this.locationFieldsTelemetryPatcher.patch({
      fieldsToDelete: [SENTRY_MODE_FIELD],
      fieldsToUpsert: {},
      userId,
      vin,
    });
  }

  private async assertVehicleOwnership(userId: string, vin: string): Promise<void> {
    const isOwned = await this.vehicleRepository.existsBy({ userId, vin });

    if (!isOwned) {
      throw new NotFoundException('Vehicle not found');
    }
  }
}
