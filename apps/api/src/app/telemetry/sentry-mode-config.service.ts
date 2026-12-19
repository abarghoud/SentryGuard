import { Injectable } from '@nestjs/common';
import { TelemetryConfigService } from './telemetry-config.service';
import { ConfigureTelemetryResult } from './telemetry-config.types';
import { resolveSentryModeIntervalSeconds } from './telemetry-interval.util';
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
      fieldsToUpsert: { SentryMode: { interval_seconds: resolveSentryModeIntervalSeconds() } },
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
