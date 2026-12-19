import { Injectable } from '@nestjs/common';

import { AlertEventType } from '../../../entities/alert-event.entity';
import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { QuietLocationOwner } from './quiet-location.types';
import { isQuietLocationApplicable, resolveQuietLocationSuppression } from './quiet-location-suppression.util';
import { VehicleLocationTracker } from './vehicle-location-tracker.service';

@Injectable()
export class QuietLocationAlertFilter {
  constructor(private readonly vehicleLocationTracker: VehicleLocationTracker) {}

  public async findSuppressedUserIds(
    owners: QuietLocationOwner[],
    telemetryMessage: TelemetryMessage,
    alertType: AlertEventType
  ): Promise<Set<string>> {
    if (!owners.some((owner) => isQuietLocationApplicable(owner, alertType))) {
      return new Set();
    }

    const presentPlaces = await this.vehicleLocationTracker.findPresentPlaces(telemetryMessage);
    const suppressedOwners = owners.filter((owner) => resolveQuietLocationSuppression(owner, presentPlaces, alertType) !== null);

    return new Set(suppressedOwners.map((owner) => owner.userId));
  }
}
