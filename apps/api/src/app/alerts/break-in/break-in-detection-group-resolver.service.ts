import { Injectable, Logger } from '@nestjs/common';

import { AlertEventType } from '../../../entities/alert-event.entity';
import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { QuietLocationAlertFilter } from '../quiet-locations/quiet-location-alert-filter.service';
import { BreakInDetectionGroup, VehicleBreakInDetectionSettingsService } from './vehicle-break-in-detection-settings.service';

@Injectable()
export class BreakInDetectionGroupResolver {
  private readonly logger = new Logger(BreakInDetectionGroupResolver.name);

  constructor(
    private readonly detectionSettingsService: VehicleBreakInDetectionSettingsService,
    private readonly quietLocationAlertFilter: QuietLocationAlertFilter
  ) {}

  public async findGroups(vin: string): Promise<BreakInDetectionGroup[]> {
    return await this.detectionSettingsService.findGroupsByVin(vin);
  }

  public async excludeQuietOwners(telemetryMessage: TelemetryMessage, group: BreakInDetectionGroup): Promise<BreakInDetectionGroup> {
    const quietUserIds = await this.quietLocationAlertFilter.findSuppressedUserIds(group.vehicles, telemetryMessage, AlertEventType.BreakIn);

    if (quietUserIds.size > 0) {
      this.logger.log(`[QUIET_LOCATION] No break-in counter-measure for ${quietUserIds.size} owner(s) of VIN ${telemetryMessage.vin}: vehicle at a quiet location`);
    }

    const vehiclesToProtect = group.vehicles.filter((vehicle) => !quietUserIds.has(vehicle.userId));

    return { ...group, vehicles: vehiclesToProtect };
  }
}
