import { Injectable } from '@nestjs/common';
import { SENTRY_MODE_INTERVAL_SECONDS } from '../../config/telemetry-interval.config';
import { TelemetryConfigService } from './telemetry-config.service';
import { ConfigureTelemetryResult } from './telemetry-config.types';
import { LocationFieldsTelemetryPatcher } from './location-fields-telemetry-patcher.service';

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
      fieldsToUpsert: { SentryMode: { interval_seconds: SENTRY_MODE_INTERVAL_SECONDS } },
      hasMonitoring: true,
      userId,
      vin,
    });

    if (result?.success) {
      await this.telemetryConfigService.updateVehicleTelemetryStatus(userId, vin, true);
    }

    return result;
  }
}
