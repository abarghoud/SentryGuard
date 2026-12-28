import { apiClient, tokenStore } from '../../core/api';
import { VehicleApiRepository } from './data/vehicle.api-repository';
import { VehicleMockRepository } from './data/vehicle.mock-repository';
import { VehicleRepositoryRequirements } from './domain/vehicle.repository.requirements';
import { BreakInDetection, OffensiveResponse, QuietLocations, Vehicle, VehicleActionResponse } from './domain/entities';
import {
  ConfigureTelemetryUseCase,
  DeleteTelemetryConfigUseCase,
  GetVehiclesUseCase,
  ToggleBreakInMonitoringUseCase,
  UpdateAlertSoundsUseCase,
  UpdateBreakInDetectionUseCase,
  UpdateOffensiveResponseUseCase,
  UpdateQuietLocationsUseCase,
} from './domain/use-cases/vehicles.use-cases';
import { createUseVehiclesQuery } from './presentation/queries/use-vehicles-query';

class DynamicVehicleRepository implements VehicleRepositoryRequirements {
  public constructor(
    private readonly apiRepo: VehicleRepositoryRequirements,
    private readonly mockRepo: VehicleRepositoryRequirements
  ) {}

  private getRepo(): VehicleRepositoryRequirements {
    return tokenStore.isDemo() ? this.mockRepo : this.apiRepo;
  }

  public async getVehicles(): Promise<Vehicle[]> {
    return this.getRepo().getVehicles();
  }

  public async configureTelemetry(vin: string): Promise<VehicleActionResponse> {
    return this.getRepo().configureTelemetry(vin);
  }

  public async deleteTelemetryConfig(vin: string): Promise<VehicleActionResponse> {
    return this.getRepo().deleteTelemetryConfig(vin);
  }

  public async toggleBreakInMonitoring(vin: string, shouldEnable: boolean): Promise<VehicleActionResponse> {
    return this.getRepo().toggleBreakInMonitoring(vin, shouldEnable);
  }

  public async updateAlertSounds(
    vin: string,
    payload: { breakInAlertSound?: string; sentryAlertSound?: string },
  ): Promise<VehicleActionResponse> {
    return this.getRepo().updateAlertSounds(vin, payload);
  }

  public async updateBreakInDetection(vin: string, breakInDetection: BreakInDetection): Promise<VehicleActionResponse> {
    return this.getRepo().updateBreakInDetection(vin, breakInDetection);
  }

  public async updateOffensiveResponse(
    vin: string,
    payload: { breakInOffensiveResponse?: OffensiveResponse; autoSentryEnabled?: boolean },
  ): Promise<VehicleActionResponse> {
    return this.getRepo().updateOffensiveResponse(vin, payload);
  }

  public async updateQuietLocations(vin: string, quietLocations: QuietLocations): Promise<VehicleActionResponse> {
    return this.getRepo().updateQuietLocations(vin, quietLocations);
  }
}

export const vehicleRepository = new DynamicVehicleRepository(
  new VehicleApiRepository(apiClient),
  new VehicleMockRepository()
);

export const getVehiclesUseCase = new GetVehiclesUseCase(vehicleRepository);
export const configureTelemetryUseCase = new ConfigureTelemetryUseCase(vehicleRepository);
export const deleteTelemetryConfigUseCase = new DeleteTelemetryConfigUseCase(vehicleRepository);
export const toggleBreakInMonitoringUseCase = new ToggleBreakInMonitoringUseCase(vehicleRepository);
export const updateAlertSoundsUseCase = new UpdateAlertSoundsUseCase(vehicleRepository);
export const updateBreakInDetectionUseCase = new UpdateBreakInDetectionUseCase(vehicleRepository);
export const updateOffensiveResponseUseCase = new UpdateOffensiveResponseUseCase(vehicleRepository);
export const updateQuietLocationsUseCase = new UpdateQuietLocationsUseCase(vehicleRepository);

export const useVehiclesQuery = createUseVehiclesQuery({ getVehiclesUseCase });
