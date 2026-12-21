import { Injectable } from '@nestjs/common';
import { SENTRY_MODE_INTERVAL_SECONDS } from '../../config/telemetry-interval.config';
import { GENERIC_ERROR_MESSAGES, SUCCESS_MESSAGES } from './telemetry-config.constants';
import { TelemetryConfigService } from './telemetry-config.service';
import { ConfigureTelemetryResult, DeleteTelemetryConfigResponse } from './telemetry-config.types';
import { LocationFieldsTelemetryPatcher } from './location-fields-telemetry-patcher.service';

const SENTRY_MODE_FIELD = 'SentryMode';

@Injectable()
export class SentryModeConfigService {
  constructor(
    private readonly telemetryConfigService: TelemetryConfigService,
    private readonly locationFieldsTelemetryPatcher: LocationFieldsTelemetryPatcher
  ) {}

  async configureTelemetry(
    vin: string,
    userId: string
  ): Promise<ConfigureTelemetryResult | null> {
    const result = await this.locationFieldsTelemetryPatcher.patch({
      fieldsToDelete: [],
      fieldsToUpsert: { [SENTRY_MODE_FIELD]: { interval_seconds: SENTRY_MODE_INTERVAL_SECONDS } },
      userId,
      vin,
    });

    if (result?.success) {
      await this.telemetryConfigService.updateVehicleTelemetryStatus(userId, vin, true);
    }

    return result;
  }

  public async removeTelemetry(vin: string, userId: string): Promise<DeleteTelemetryConfigResponse> {
    const result = await this.locationFieldsTelemetryPatcher.patch({
      fieldsToDelete: [SENTRY_MODE_FIELD],
      fieldsToUpsert: {},
      userId,
      vin,
    });

    if (!result?.success) {
      return { success: false, message: GENERIC_ERROR_MESSAGES.ERROR_DELETING_TELEMETRY };
    }

    await this.telemetryConfigService.updateVehicleTelemetryStatus(userId, vin, false);

    return { success: true, message: SUCCESS_MESSAGES.CONFIG_DELETED_SUCCESSFULLY };
  }
}
