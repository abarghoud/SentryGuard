import { BreakInDetection, OffensiveResponse, QuietLocations, Vehicle, VehicleActionResponse } from '../entities';

export interface GetVehiclesRequirements {
  execute(): Promise<Vehicle[]>;
}

export interface ConfigureTelemetryRequirements {
  execute(vin: string): Promise<VehicleActionResponse>;
}

export interface DeleteTelemetryConfigRequirements {
  execute(vin: string): Promise<VehicleActionResponse>;
}

export interface ToggleBreakInMonitoringRequirements {
  execute(vin: string, shouldEnable: boolean): Promise<VehicleActionResponse>;
}

export interface UpdateAlertSoundsRequirements {
  execute(
    vin: string,
    payload: { breakInAlertSound?: string; sentryAlertSound?: string },
  ): Promise<VehicleActionResponse>;
}

export interface UpdateBreakInDetectionRequirements {
  execute(vin: string, breakInDetection: BreakInDetection): Promise<VehicleActionResponse>;
}

export interface UpdateOffensiveResponseRequirements {
  execute(
    vin: string,
    payload: { breakInOffensiveResponse?: OffensiveResponse; autoSentryEnabled?: boolean },
  ): Promise<VehicleActionResponse>;
}

export interface UpdateQuietLocationsRequirements {
  execute(vin: string, quietLocations: QuietLocations): Promise<VehicleActionResponse>;
}
