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

    return await this.applySentryModeChange(vin, userId, true);
  }

  public async removeTelemetry(vin: string, userId: string): Promise<DeleteTelemetryConfigResponse> {
    await this.assertVehicleOwnership(userId, vin);

    return await this.removeOwnedTelemetry(vin, userId);
  }

  private async applySentryModeChange(vin: string, userId: string, enabled: boolean): Promise<ConfigureTelemetryResult | null> {
    const result = await this.patchSentryMode(vin, userId, enabled);

    if (result?.success) {
      await this.telemetryConfigService.updateVehicleTelemetryStatus(userId, vin, enabled);
    }

    return result;
  }

  private async removeOwnedTelemetry(vin: string, userId: string): Promise<DeleteTelemetryConfigResponse> {
    const result = await this.patchSentryMode(vin, userId, false);

    if (!result?.success) {
      return { message: GENERIC_ERROR_MESSAGES.ERROR_DELETING_TELEMETRY, success: false };
    }

    await this.telemetryConfigService.updateVehicleTelemetryStatus(userId, vin, false);

    return { message: SUCCESS_MESSAGES.CONFIG_DELETED_SUCCESSFULLY, success: true };
  }

  private async patchSentryMode(vin: string, userId: string, enabled: boolean): Promise<ConfigureTelemetryResult | null> {
    return await this.locationFieldsTelemetryPatcher.patch({
      fieldsToDelete: enabled ? [] : [SENTRY_MODE_FIELD],
      fieldsToUpsert: enabled ? { [SENTRY_MODE_FIELD]: { interval_seconds: SENTRY_MODE_INTERVAL_SECONDS } } : {},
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
