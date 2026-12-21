import { mock, MockProxy } from 'jest-mock-extended';
import { BreakInSensitivity } from '@sentryguard/vehicles-domain';

import { OffensiveResponse, QuietLocations, Vehicle, VehicleActionResponse } from '../entities';
import { VehicleRepositoryRequirements } from '../vehicle.repository.requirements';
import {
  ConfigureTelemetryUseCase,
  DeleteTelemetryConfigUseCase,
  GetVehiclesUseCase,
  ToggleBreakInMonitoringUseCase,
  UpdateAlertSoundsUseCase,
  UpdateBreakInDetectionUseCase,
  UpdateOffensiveResponseUseCase,
  UpdateQuietLocationsUseCase,
} from './vehicles.use-cases';

describe('The vehicles use cases', () => {
  const fakeVin = 'VIN123';
  let mockRepository: MockProxy<VehicleRepositoryRequirements>;

  beforeEach(() => {
    mockRepository = mock<VehicleRepositoryRequirements>();
  });

  describe('The GetVehiclesUseCase class', () => {
    describe('When vehicles are available', () => {
      let result: Vehicle[];
      const expectedVehicles = [{ vin: fakeVin }] as unknown as Vehicle[];

      beforeEach(async () => {
        mockRepository.getVehicles.mockResolvedValue(expectedVehicles);
        result = await new GetVehiclesUseCase(mockRepository).execute();
      });

      it('should return the vehicles from the repository', () => {
        expect(result).toBe(expectedVehicles);
      });
    });
  });

  describe('The ConfigureTelemetryUseCase class', () => {
    describe('When configuring telemetry for a vehicle', () => {
      const expectedResponse = { message: 'ok' } as VehicleActionResponse;
      let result: VehicleActionResponse;

      beforeEach(async () => {
        mockRepository.configureTelemetry.mockResolvedValue(expectedResponse);
        result = await new ConfigureTelemetryUseCase(mockRepository).execute(fakeVin);
      });

      it('should delegate to the repository with the vin', () => {
        expect(mockRepository.configureTelemetry).toHaveBeenCalledWith(fakeVin);
      });

      it('should return the repository response', () => {
        expect(result).toBe(expectedResponse);
      });
    });
  });

  describe('The DeleteTelemetryConfigUseCase class', () => {
    describe('When deleting a telemetry config', () => {
      beforeEach(async () => {
        mockRepository.deleteTelemetryConfig.mockResolvedValue({ message: 'ok' } as VehicleActionResponse);
        await new DeleteTelemetryConfigUseCase(mockRepository).execute(fakeVin);
      });

      it('should delegate to the repository with the vin', () => {
        expect(mockRepository.deleteTelemetryConfig).toHaveBeenCalledWith(fakeVin);
      });
    });
  });

  describe('The ToggleBreakInMonitoringUseCase class', () => {
    describe('When enabling break-in monitoring', () => {
      beforeEach(async () => {
        mockRepository.toggleBreakInMonitoring.mockResolvedValue({ message: 'ok' } as VehicleActionResponse);
        await new ToggleBreakInMonitoringUseCase(mockRepository).execute(fakeVin, true);
      });

      it('should delegate to the repository with the vin and flag', () => {
        expect(mockRepository.toggleBreakInMonitoring).toHaveBeenCalledWith(fakeVin, true);
      });
    });
  });

  describe('The UpdateAlertSoundsUseCase class', () => {
    describe('When updating the sentry alert sound', () => {
      beforeEach(async () => {
        await new UpdateAlertSoundsUseCase(mockRepository).execute(fakeVin, { sentryAlertSound: 'cyber_pulse.wav' });
      });

      it('should delegate to the repository', () => {
        expect(mockRepository.updateAlertSounds).toHaveBeenCalledWith(fakeVin, {
          sentryAlertSound: 'cyber_pulse.wav',
        });
      });
    });
  });

  describe('The UpdateOffensiveResponseUseCase class', () => {
    describe('When updating the offensive response', () => {
      beforeEach(async () => {
        mockRepository.updateOffensiveResponse.mockResolvedValue({ message: 'ok' } as VehicleActionResponse);
        await new UpdateOffensiveResponseUseCase(mockRepository).execute(fakeVin, {
          breakInOffensiveResponse: OffensiveResponse.Honk,
        });
      });

      it('should forward the arguments to the repository', () => {
        expect(mockRepository.updateOffensiveResponse).toHaveBeenCalledWith(fakeVin, {
          breakInOffensiveResponse: OffensiveResponse.Honk,
        });
      });
    });
  });

  describe('The UpdateBreakInDetectionUseCase class', () => {
    describe('When saving the break-in detection settings', () => {
      const fakeBreakInDetection = { reactionDelaySeconds: 20, sensitivity: BreakInSensitivity.RepeatedPulls };
      const expectedResponse = { message: 'ok', success: true } as VehicleActionResponse;
      let result: VehicleActionResponse;

      beforeEach(async () => {
        mockRepository.updateBreakInDetection.mockResolvedValue(expectedResponse);
        result = await new UpdateBreakInDetectionUseCase(mockRepository).execute(fakeVin, fakeBreakInDetection);
      });

      it('should save the settings for the vehicle', () => {
        expect(mockRepository.updateBreakInDetection).toHaveBeenCalledWith(fakeVin, fakeBreakInDetection);
      });

      it('should return the repository response', () => {
        expect(result).toBe(expectedResponse);
      });
    });
  });

  describe('The UpdateQuietLocationsUseCase class', () => {
    const fakeQuietLocations: QuietLocations = { favorites: true, home: false, includeBreakIn: false, work: false };

    beforeEach(async () => {
      mockRepository.updateQuietLocations.mockResolvedValue({ message: 'ok' } as VehicleActionResponse);
      await new UpdateQuietLocationsUseCase(mockRepository).execute(fakeVin, fakeQuietLocations);
    });

    it('should save the quiet locations of the vehicle', () => {
      expect(mockRepository.updateQuietLocations).toHaveBeenCalledWith(fakeVin, fakeQuietLocations);
    });
  });
});
