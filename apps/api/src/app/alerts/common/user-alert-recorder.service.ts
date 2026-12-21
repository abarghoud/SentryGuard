import { Injectable, Logger } from '@nestjs/common';

import { AlertEventType } from '../../../entities/alert-event.entity';
import { Vehicle } from '../../../entities/vehicle.entity';
import { NotificationsService } from '../../notifications/notifications.service';
import { AlertsService } from '../alerts.service';
import { AlertSuppressionReason } from '../enums/alert-suppression-reason.enum';
import { QuietLocationAlertFilter } from '../quiet-locations/quiet-location-alert-filter.service';
import { AlertDispatchConfig, RecordedAlert } from './alert-delivery.types';

interface AlertRecording {
  config: AlertDispatchConfig;
  detectedAt: Date;
  vehicleDisplayName: string | undefined;
}

@Injectable()
export class UserAlertRecorder {
  private readonly logger = new Logger(UserAlertRecorder.name);

  constructor(
    private readonly alertsService: AlertsService,
    private readonly notificationsService: NotificationsService,
    private readonly quietLocationAlertFilter: QuietLocationAlertFilter
  ) {}

  public async record(vehicles: Vehicle[], config: AlertDispatchConfig): Promise<RecordedAlert[]> {
    const owners = this.listOwners(vehicles);
    const quietUserIds = await this.quietLocationAlertFilter.findSuppressedUserIds(owners, config.telemetryMessage, config.type);
    const recording: AlertRecording = {
      config,
      detectedAt: config.detectedAt ?? new Date(),
      vehicleDisplayName: vehicles[0].display_name,
    };
    const pendingAlerts = owners.map((owner) => {
      const isAtQuietLocation = quietUserIds.has(owner.userId);

      return this.recordForOwner(owner.userId, isAtQuietLocation, recording);
    });

    return Promise.all(pendingAlerts);
  }

  private listOwners(vehicles: Vehicle[]): Vehicle[] {
    const vehicleByUserId = new Map<string, Vehicle>();

    for (const vehicle of vehicles) {
      vehicleByUserId.set(vehicle.userId, vehicle);
    }

    return [...vehicleByUserId.values()];
  }

  private async recordForOwner(userId: string, isAtQuietLocation: boolean, recording: AlertRecording): Promise<RecordedAlert> {
    const suppressionReason = await this.resolveSuppressionReason(userId, isAtQuietLocation, recording.config.type);
    const alertEventId = await this.save(userId, suppressionReason, recording);

    return { alertEventId, detectedAt: recording.detectedAt, suppressionReason, userId };
  }

  private async resolveSuppressionReason(userId: string, isAtQuietLocation: boolean, type: AlertEventType): Promise<AlertSuppressionReason | null> {
    const isMuted = await this.resolveIsMuted(userId, type);

    if (isMuted) {
      return AlertSuppressionReason.Muted;
    }

    return isAtQuietLocation ? AlertSuppressionReason.QuietLocation : null;
  }

  private async resolveIsMuted(userId: string, type: AlertEventType): Promise<boolean> {
    if (type !== AlertEventType.Sentry) {
      return false;
    }

    return await this.notificationsService.isMuted(userId);
  }

  private async save(userId: string, suppressionReason: AlertSuppressionReason | null, recording: AlertRecording): Promise<string> {
    const { severity, telemetryMessage, type } = recording.config;
    const { vehicleDisplayName } = recording;
    const { correlationId, vin } = telemetryMessage;

    if (suppressionReason === null) {
      return await this.alertsService.record(userId, vin, type, severity, vehicleDisplayName);
    }

    this.logger.log(`[ALERT_SUPPRESSED] ${type} alert for VIN ${vin} not sent to user ${userId}: ${suppressionReason} (correlation: ${correlationId})`);
    return await this.alertsService.recordSuppressed(userId, vin, type, severity, suppressionReason, vehicleDisplayName);
  }
}
