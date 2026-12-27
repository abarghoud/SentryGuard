import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { QUIET_LOCATION_RESEND_INTERVAL_SECONDS } from '../../config/quiet-location.config';
import { SENTRY_MODE_INTERVAL_SECONDS } from '../../config/telemetry-interval.config';
import { Vehicle } from '../../entities/vehicle.entity';
import { QuietLocationOwner } from '../alerts/quiet-locations/quiet-location.types';
import { VehicleLocationTracker } from '../alerts/quiet-locations/vehicle-location-tracker.service';
import { LocationFieldsPatchPlan } from './location-fields-patch-plan';
import { TelemetryConfigService } from './telemetry-config.service';
import { ConfigureTelemetryResult, LocationAwareTelemetryPatch, TelemetryConfig, TelemetryFieldConfig } from './telemetry-config.types';
import { VehicleTelemetryConfigLock } from './vehicle-telemetry-config-lock.service';

@Injectable()
export class LocationFieldsTelemetryPatcher {
  constructor(
    private readonly telemetryConfigService: TelemetryConfigService,
    private readonly vehicleLocationTracker: VehicleLocationTracker,
    private readonly configLock: VehicleTelemetryConfigLock,
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>
  ) {}

  public async patch(request: LocationAwareTelemetryPatch): Promise<ConfigureTelemetryResult | null> {
    return await this.configLock.runExclusive(request.vin, () => this.patchExclusively(request));
  }

  private async patchExclusively(request: LocationAwareTelemetryPatch): Promise<ConfigureTelemetryResult | null> {
    const currentConfig = await this.readCurrentConfig(request);

    if (currentConfig === null) {
      return null;
    }

    const plan = await this.planPatch(request, currentConfig);
    const result = await this.push(request, currentConfig, plan);

    return await this.settle(request, plan, result);
  }

  private async settle(
    request: LocationAwareTelemetryPatch,
    plan: LocationFieldsPatchPlan,
    result: ConfigureTelemetryResult | null
  ): Promise<ConfigureTelemetryResult | null> {
    if (result === null) {
      return await this.settleUnknownOutcome(request, plan);
    }

    if (result.success) {
      await this.completePatch(request, plan);
    }

    return result;
  }

  private async settleUnknownOutcome(request: LocationAwareTelemetryPatch, plan: LocationFieldsPatchPlan): Promise<ConfigureTelemetryResult | null> {
    const configAfterwards = await this.readCurrentConfig(request);

    if (configAfterwards === null) {
      await this.vehicleLocationTracker.forget(request.vin, plan.listPlacesToForget());
      return null;
    }

    return await this.completeIfApplied(request, plan, configAfterwards);
  }

  private async completeIfApplied(
    request: LocationAwareTelemetryPatch,
    plan: LocationFieldsPatchPlan,
    configAfterwards: TelemetryConfig
  ): Promise<ConfigureTelemetryResult | null> {
    const isApplied = plan.isAppliedIn(this.listFields(configAfterwards));

    if (!isApplied) {
      return null;
    }

    await this.completePatch(request, plan);

    return { skippedVehicle: null, success: true };
  }

  private async readCurrentConfig({ userId, vin }: LocationAwareTelemetryPatch): Promise<TelemetryConfig | null> {
    try {
      return await this.telemetryConfigService.checkTelemetryConfig(vin, userId);
    } catch {
      return null;
    }
  }

  private async planPatch(request: LocationAwareTelemetryPatch, currentConfig: TelemetryConfig): Promise<LocationFieldsPatchPlan> {
    const currentFields = this.listFields(currentConfig);
    const owners = await this.findOwners(request);

    return new LocationFieldsPatchPlan(currentFields, request, owners, this.buildLocationFieldConfig());
  }

  private async push(
    { userId, vin }: LocationAwareTelemetryPatch,
    currentConfig: TelemetryConfig,
    plan: LocationFieldsPatchPlan
  ): Promise<ConfigureTelemetryResult | null> {
    if (plan.isNoop()) {
      return { skippedVehicle: null, success: true };
    }

    return await this.telemetryConfigService.applyTelemetryFieldPatch(vin, userId, currentConfig, plan.buildPatch());
  }

  private async completePatch({ ownerSettingsToSave, vin }: LocationAwareTelemetryPatch, plan: LocationFieldsPatchPlan): Promise<void> {
    if (ownerSettingsToSave) {
      const { userId, ...settings } = ownerSettingsToSave;

      await this.vehicleRepository.update({ userId, vin }, settings);
    }

    await this.vehicleLocationTracker.forget(vin, plan.listPlacesToForget());
  }

  private async findOwners({ ownerSettingsToSave, vin }: LocationAwareTelemetryPatch): Promise<QuietLocationOwner[]> {
    const owners: QuietLocationOwner[] = await this.vehicleRepository.find({
      select: { quiet_at_favorites: true, quiet_at_home: true, quiet_at_work: true, quiet_includes_break_in: true, userId: true },
      where: { vin },
    });

    if (!ownerSettingsToSave) {
      return owners;
    }

    const otherOwners = owners.filter((owner) => owner.userId !== ownerSettingsToSave.userId);

    return [...otherOwners, ownerSettingsToSave];
  }

  private listFields(telemetryConfig: TelemetryConfig): string[] {
    return Object.keys(telemetryConfig.config?.fields ?? {});
  }

  private buildLocationFieldConfig(): TelemetryFieldConfig {
    return {
      interval_seconds: SENTRY_MODE_INTERVAL_SECONDS,
      resend_interval_seconds: QUIET_LOCATION_RESEND_INTERVAL_SECONDS,
    };
  }
}
