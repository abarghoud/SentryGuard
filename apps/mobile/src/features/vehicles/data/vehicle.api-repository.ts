import { ApiClientRequirements } from '../../../core/api/api-client';
import { BreakInDetection, OffensiveResponse, QuietLocations, Vehicle, VehicleActionResponse } from '../domain/entities';
import { VehicleRepositoryRequirements } from '../domain/vehicle.repository.requirements';

export class VehicleApiRepository implements VehicleRepositoryRequirements {
  public constructor(private readonly client: ApiClientRequirements) {}

  public async getVehicles(): Promise<Vehicle[]> {
    return this.client.request<Vehicle[]>('/telemetry-config/vehicles');
  }

  public async configureTelemetry(vin: string): Promise<VehicleActionResponse> {
    return this.client.request<VehicleActionResponse>(`/telemetry-config/configure/${vin}`, {
      method: 'POST',
    });
  }

  public async deleteTelemetryConfig(vin: string): Promise<VehicleActionResponse> {
    return this.client.request<VehicleActionResponse>(`/telemetry-config/${vin}`, {
      method: 'DELETE',
    });
  }

  public async toggleBreakInMonitoring(vin: string, shouldEnable: boolean): Promise<VehicleActionResponse> {
    return this.client.request<VehicleActionResponse>(
      `/telemetry-config/break-in-monitoring/${vin}/${shouldEnable ? 'enable' : 'disable'}`,
      { method: 'POST' }
    );
  }

  public async updateAlertSounds(
    vin: string,
    payload: { breakInAlertSound?: string; sentryAlertSound?: string },
  ): Promise<VehicleActionResponse> {
    return this.client.request<VehicleActionResponse>(`/vehicle-alert-sounds/${vin}`, {
      body: JSON.stringify({
        ...(payload.sentryAlertSound !== undefined ? { sentry_alert_sound: payload.sentryAlertSound } : {}),
        ...(payload.breakInAlertSound !== undefined ? { break_in_alert_sound: payload.breakInAlertSound } : {}),
      }),
      method: 'PATCH',
    });
  }

  public async updateBreakInDetection(vin: string, breakInDetection: BreakInDetection): Promise<VehicleActionResponse> {
    return this.client.request<VehicleActionResponse>(`/vehicles/${vin}/break-in-detection`, {
      body: JSON.stringify(breakInDetection),
      method: 'PATCH',
    });
  }

  public async updateOffensiveResponse(
    vin: string,
    payload: { breakInOffensiveResponse?: OffensiveResponse; autoSentryEnabled?: boolean },
  ): Promise<VehicleActionResponse> {
    return this.client.request<VehicleActionResponse>(`/offensive-response/${vin}`, {
      body: JSON.stringify({
        ...(payload.breakInOffensiveResponse !== undefined
          ? { break_in_offensive_response: payload.breakInOffensiveResponse }
          : {}),
        ...(payload.autoSentryEnabled !== undefined
          ? { break_in_auto_sentry_mode_enabled: payload.autoSentryEnabled }
          : {}),
      }),
      method: 'PATCH',
    });
  }

  public async updateQuietLocations(vin: string, quietLocations: QuietLocations): Promise<VehicleActionResponse> {
    return this.client.request<VehicleActionResponse>(`/vehicles/${vin}/quiet-locations`, {
      body: JSON.stringify(quietLocations),
      method: 'PATCH',
    });
  }
}
