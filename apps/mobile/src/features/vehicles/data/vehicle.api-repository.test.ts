import { mock, MockProxy } from 'jest-mock-extended';
import { BreakInSensitivity } from '@sentryguard/vehicles-domain';

import { ApiClientRequirements } from '../../../core/api/api-client';
import { OffensiveResponse, QuietLocations, Vehicle, VehicleActionResponse } from '../domain/entities';
import { VehicleApiRepository } from './vehicle.api-repository';

describe('The VehicleApiRepository class', () => {
  const fakeVin = 'VIN123';
  let mockClient: MockProxy<ApiClientRequirements>;
  let repository: VehicleApiRepository;

  beforeEach(() => {
    mockClient = mock<ApiClientRequirements>();
    repository = new VehicleApiRepository(mockClient);
  });

  describe('The getVehicles() method', () => {
    describe('When the API returns vehicles', () => {
      let result: Vehicle[];
      const expectedVehicles = [{ vin: fakeVin }] as unknown as Vehicle[];

      beforeEach(async () => {
        mockClient.request.mockResolvedValue(expectedVehicles);
        result = await repository.getVehicles();
      });

      it('should request the vehicles endpoint', () => {
        expect(mockClient.request).toHaveBeenCalledWith('/telemetry-config/vehicles');
      });

      it('should return the vehicles', () => {
        expect(result).toBe(expectedVehicles);
      });
    });
  });

  describe('The configureTelemetry() method', () => {
    describe('When configuring telemetry', () => {
      beforeEach(async () => {
        mockClient.request.mockResolvedValue({} as VehicleActionResponse);
        await repository.configureTelemetry(fakeVin);
      });

      it('should POST to the configure endpoint', () => {
        expect(mockClient.request).toHaveBeenCalledWith(`/telemetry-config/configure/${fakeVin}`, { method: 'POST' });
      });
    });
  });

  describe('The toggleBreakInMonitoring() method', () => {
    describe('When enabling monitoring', () => {
      beforeEach(async () => {
        mockClient.request.mockResolvedValue({} as VehicleActionResponse);
        await repository.toggleBreakInMonitoring(fakeVin, true);
      });

      it('should POST to the enable endpoint', () => {
        expect(mockClient.request).toHaveBeenCalledWith(`/telemetry-config/break-in-monitoring/${fakeVin}/enable`, {
          method: 'POST',
        });
      });
    });

    describe('When disabling monitoring', () => {
      beforeEach(async () => {
        mockClient.request.mockResolvedValue({} as VehicleActionResponse);
        await repository.toggleBreakInMonitoring(fakeVin, false);
      });

      it('should POST to the disable endpoint', () => {
        expect(mockClient.request).toHaveBeenCalledWith(`/telemetry-config/break-in-monitoring/${fakeVin}/disable`, {
          method: 'POST',
        });
      });
    });
  });

  describe('The updateAlertSounds() method', () => {
    describe('When only the sentry sound is provided', () => {
      beforeEach(async () => {
        mockClient.request.mockResolvedValue({} as VehicleActionResponse);
        await repository.updateAlertSounds(fakeVin, { sentryAlertSound: 'cyber_pulse.wav' });
      });

      it('should PATCH the vehicle alert sounds endpoint with the sentry sound only', () => {
        expect(mockClient.request).toHaveBeenCalledWith(`/vehicle-alert-sounds/${fakeVin}`, {
          body: JSON.stringify({ sentry_alert_sound: 'cyber_pulse.wav' }),
          method: 'PATCH',
        });
      });
    });

    describe('When only the break-in sound is provided', () => {
      beforeEach(async () => {
        mockClient.request.mockResolvedValue({} as VehicleActionResponse);
        await repository.updateAlertSounds(fakeVin, { breakInAlertSound: 'default' });
      });

      it('should PATCH the vehicle alert sounds endpoint with the break-in sound only', () => {
        expect(mockClient.request).toHaveBeenCalledWith(`/vehicle-alert-sounds/${fakeVin}`, {
          body: JSON.stringify({ break_in_alert_sound: 'default' }),
          method: 'PATCH',
        });
      });
    });
  });

  describe('The updateBreakInDetection() method', () => {
    describe('When saving the break-in detection settings', () => {
      beforeEach(async () => {
        mockClient.request.mockResolvedValue({ message: 'ok', success: true });
        await repository.updateBreakInDetection(fakeVin, {
          reactionDelaySeconds: 20,
          sensitivity: BreakInSensitivity.RepeatedPulls,
        });
      });

      it('should patch the break-in detection endpoint of the vehicle', () => {
        expect(mockClient.request).toHaveBeenCalledWith(`/vehicles/${fakeVin}/break-in-detection`, {
          body: JSON.stringify({ reactionDelaySeconds: 20, sensitivity: 'repeated_pulls' }),
          method: 'PATCH',
        });
      });
    });
  });

  describe('The updateOffensiveResponse() method', () => {
    describe('When enabling the break-in offensive response', () => {
      beforeEach(async () => {
        mockClient.request.mockResolvedValue({} as VehicleActionResponse);
        await repository.updateOffensiveResponse(fakeVin, {
          breakInOffensiveResponse: OffensiveResponse.Honk,
        });
      });

      it('should PATCH the offensive-response endpoint with the break-in response', () => {
        expect(mockClient.request).toHaveBeenCalledWith(`/offensive-response/${fakeVin}`, {
          body: JSON.stringify({
            break_in_offensive_response: OffensiveResponse.Honk,
          }),
          method: 'PATCH',
        });
      });
    });

    describe('When disabling the break-in offensive response', () => {
      beforeEach(async () => {
        mockClient.request.mockResolvedValue({} as VehicleActionResponse);
        await repository.updateOffensiveResponse(fakeVin, {
          breakInOffensiveResponse: OffensiveResponse.Disabled,
        });
      });

      it('should PATCH with the disabled response', () => {
        expect(mockClient.request).toHaveBeenCalledWith(`/offensive-response/${fakeVin}`, {
          body: JSON.stringify({
            break_in_offensive_response: OffensiveResponse.Disabled,
          }),
          method: 'PATCH',
        });
      });
    });

    describe('When enabling auto sentry mode', () => {
      beforeEach(async () => {
        mockClient.request.mockResolvedValue({} as VehicleActionResponse);
        await repository.updateOffensiveResponse(fakeVin, { autoSentryEnabled: true });
      });

      it('should PATCH with the auto sentry flag', () => {
        expect(mockClient.request).toHaveBeenCalledWith(`/offensive-response/${fakeVin}`, {
          body: JSON.stringify({
            break_in_auto_sentry_mode_enabled: true,
          }),
          method: 'PATCH',
        });
      });
    });
  });

  describe('The updateQuietLocations() method', () => {
    const fakeQuietLocations: QuietLocations = { favorites: false, home: true, includeBreakIn: false, work: true };

    beforeEach(async () => {
      mockClient.request.mockResolvedValue({} as VehicleActionResponse);
      await repository.updateQuietLocations(fakeVin, fakeQuietLocations);
    });

    it('should PATCH the vehicle quiet-locations endpoint with the flags', () => {
      expect(mockClient.request).toHaveBeenCalledWith(`/vehicles/${fakeVin}/quiet-locations`, {
        body: JSON.stringify(fakeQuietLocations),
        method: 'PATCH',
      });
    });
  });
});
