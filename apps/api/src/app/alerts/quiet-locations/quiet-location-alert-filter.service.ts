import { Injectable } from '@nestjs/common';

import { AlertEventType } from '../../../entities/alert-event.entity';
import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { QuietLocationPreferences } from './quiet-location-preferences';
import { QuietLocationOwner } from './quiet-location.types';
import { VehicleLocationTracker } from './vehicle-location-tracker.service';

@Injectable()
export class QuietLocationAlertFilter {
  constructor(private readonly vehicleLocationTracker: VehicleLocationTracker) {}

  public async findSuppressedUserIds(
    owners: QuietLocationOwner[],
    telemetryMessage: TelemetryMessage,
    alertType: AlertEventType
  ): Promise<Set<string>> {
    const ownersAbleToPause = owners.filter((owner) => this.readPreferences(owner).canPause(alertType));

    if (ownersAbleToPause.length === 0) {
      return new Set();
    }

    const presentPlaces = await this.vehicleLocationTracker.findPresentPlaces(telemetryMessage);
    const suppressedOwners = ownersAbleToPause.filter((owner) => this.readPreferences(owner).pauses(alertType, presentPlaces));
    const suppressedUserIds = suppressedOwners.map((owner) => owner.userId);

    return new Set(suppressedUserIds);
  }

  private readPreferences(owner: QuietLocationOwner): QuietLocationPreferences {
    return new QuietLocationPreferences(owner);
  }
}
