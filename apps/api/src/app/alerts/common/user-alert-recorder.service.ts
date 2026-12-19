import { Injectable, Logger } from '@nestjs/common';

import { AlertEventType } from '../../../entities/alert-event.entity';
import { Vehicle } from '../../../entities/vehicle.entity';
import { NotificationsService } from '../../notifications/notifications.service';
import { AlertsService } from '../alerts.service';
import { AlertSuppressionReason } from '../enums/alert-suppression-reason.enum';
import { QuietLocationAlertFilter } from '../quiet-locations/quiet-location-alert-filter.service';
import { AlertDispatchConfig, RecordedAlert } from './alert-delivery.types';

@Injectable()
export class UserAlertRecorder {
  private readonly logger = new Logger(UserAlertRecorder.name);

  constructor(
    private readonly alertsService: AlertsService,
    private readonly notificationsService: NotificationsService,
    private readonly quietLocationAlertFilter: QuietLocationAlertFilter
  ) {}

  public async record(vehicles: Vehicle[], config: AlertDispatchConfig): Promise<RecordedAlert[]> {
    const owners = [...new Map(vehicles.map((vehicle) => [vehicle.userId, vehicle])).values()];
    const quietUserIds = await this.quietLocationAlertFilter.findSuppressedUserIds(owners, config.telemetryMessage, config.type);
    const detectedAt = config.detectedAt ?? new Date();

    return Promise.all(
      owners.map((owner) => this.recordForOwner(owner, vehicles[0].display_name, quietUserIds.has(owner.userId), config, detectedAt))
    );
  }

  private async recordForOwner(
    owner: Vehicle,
    vehicleDisplayName: string | undefined,
    isAtQuietLocation: boolean,
    config: AlertDispatchConfig,
    detectedAt: Date
  ): Promise<RecordedAlert> {
    const isMuted = config.type === AlertEventType.Sentry && (await this.notificationsService.isMuted(owner.userId));
    const suppressionReason = isAtQuietLocation ? AlertSuppressionReason.QuietLocation : null;
    const alertEventId = await this.save(owner.userId, vehicleDisplayName, isMuted, suppressionReason, config);

    return { alertEventId, detectedAt, isMuted, suppressionReason, userId: owner.userId };
  }

  private async save(
    userId: string,
    vehicleDisplayName: string | undefined,
    isMuted: boolean,
    suppressionReason: AlertSuppressionReason | null,
    config: AlertDispatchConfig
  ): Promise<string> {
    const { severity, telemetryMessage, type } = config;

    if (suppressionReason === null) {
      return await this.alertsService.record(userId, telemetryMessage.vin, type, severity, vehicleDisplayName, isMuted);
    }

    this.logger.log(`[QUIET_LOCATION] ${type} alert for VIN ${telemetryMessage.vin} not sent to user ${userId}: vehicle at a quiet location (correlation: ${telemetryMessage.correlationId})`);
    return await this.alertsService.recordSuppressed(userId, telemetryMessage.vin, type, severity, suppressionReason, vehicleDisplayName, isMuted);
  }
}
