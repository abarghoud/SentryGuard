import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { Vehicle } from '../../entities/vehicle.entity';
import { QuietLocationSettings } from '../alerts/quiet-locations/quiet-location.types';
import { LocationFieldsTelemetryPatcher } from '../telemetry/location-fields-telemetry-patcher.service';
import { UpdateQuietLocationsResult } from './quiet-locations.types';
import { UpdateQuietLocationsDto } from './update-quiet-locations.dto';

@Injectable()
export class VehicleQuietLocationsConfigService {
  private readonly logger = new Logger(VehicleQuietLocationsConfigService.name);

  constructor(
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>,
    private readonly locationFieldsTelemetryPatcher: LocationFieldsTelemetryPatcher
  ) {}

  public async updateQuietLocations(userId: string, vin: string, dto: UpdateQuietLocationsDto): Promise<UpdateQuietLocationsResult> {
    const vehicle = await this.vehicleRepository.findOne({ where: { userId, vin } });

    if (!vehicle) {
      return { success: false };
    }

    const settings = this.toSettings(dto);
    await this.streamLocationFields(vehicle, settings);
    await this.vehicleRepository.update({ userId, vin }, settings);
    this.logger.log(`Quiet locations updated for ${vin}: ${JSON.stringify(settings)}`);

    return { ...settings, success: true };
  }

  private async streamLocationFields(vehicle: Vehicle, settings: QuietLocationSettings): Promise<void> {
    const hasMonitoring = vehicle.sentry_mode_monitoring_enabled || vehicle.break_in_monitoring_enabled;

    if (!hasMonitoring) {
      return;
    }

    const result = await this.locationFieldsTelemetryPatcher.patch({
      fieldsToDelete: [],
      fieldsToUpsert: {},
      hasMonitoring: true,
      pendingOwner: { ...settings, userId: vehicle.userId },
      userId: vehicle.userId,
      vin: vehicle.vin,
    });

    if (!result?.success) {
      throw new BadGatewayException('Failed to push telemetry configuration to Tesla');
    }
  }

  private toSettings(dto: UpdateQuietLocationsDto): QuietLocationSettings {
    return {
      quiet_at_favorites: dto.favorites,
      quiet_at_home: dto.home,
      quiet_at_work: dto.work,
      quiet_includes_break_in: dto.includeBreakIn,
    };
  }
}
