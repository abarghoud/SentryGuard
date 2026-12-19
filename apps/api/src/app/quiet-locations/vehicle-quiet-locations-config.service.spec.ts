import { BadGatewayException } from '@nestjs/common';
import { mock, MockProxy } from 'jest-mock-extended';
import { Repository } from 'typeorm';

import { Vehicle } from '../../entities/vehicle.entity';
import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import { VehicleLocationFlagRepositoryRequirements } from '../alerts/interfaces/vehicle-location-flag-repository.requirements';
import { VehicleLocationTracker } from '../alerts/quiet-locations/vehicle-location-tracker.service';
import { LocationFieldsTelemetryPatcher } from '../telemetry/location-fields-telemetry-patcher.service';
import { TelemetryConfigService } from '../telemetry/telemetry-config.service';
import { UpdateQuietLocationsResult } from './quiet-locations.types';
import { UpdateQuietLocationsDto } from './update-quiet-locations.dto';
import { VehicleQuietLocationsConfigService } from './vehicle-quiet-locations-config.service';

describe('The VehicleQuietLocationsConfigService class', () => {
  const fakeUserId = 'user-123';
  const fakeVin = 'VIN123';
  const fakeDto: UpdateQuietLocationsDto = { favorites: true, home: true, includeBreakIn: true, work: false };
  const expectedSettings = { quiet_at_favorites: true, quiet_at_home: true, quiet_at_work: false, quiet_includes_break_in: true };
  const locationField = { interval_seconds: 30, resend_interval_seconds: 3600 };
  const buildVehicle = (overrides: Partial<Vehicle> = {}): Vehicle =>
    ({
      break_in_monitoring_enabled: false,
      quiet_at_favorites: false,
      quiet_at_home: false,
      quiet_at_work: true,
      quiet_includes_break_in: false,
      sentry_mode_monitoring_enabled: true,
      userId: fakeUserId,
      vin: fakeVin,
      ...overrides,
    }) as Vehicle;

  let mockVehicleRepository: MockProxy<Repository<Vehicle>>;
  let mockTelemetryConfigService: MockProxy<TelemetryConfigService>;
  let mockVehicleLocationFlagRepository: MockProxy<VehicleLocationFlagRepositoryRequirements>;
  let service: VehicleQuietLocationsConfigService;

  beforeEach(() => {
    mockVehicleRepository = mock<Repository<Vehicle>>();
    mockVehicleRepository.find.mockResolvedValue([buildVehicle()]);
    mockTelemetryConfigService = mock<TelemetryConfigService>();
    mockTelemetryConfigService.patchTelemetryConfig.mockResolvedValue({ success: true });
    mockVehicleLocationFlagRepository = mock<VehicleLocationFlagRepositoryRequirements>();
    service = new VehicleQuietLocationsConfigService(
      mockVehicleRepository,
      new LocationFieldsTelemetryPatcher(
        mockTelemetryConfigService,
        new VehicleLocationTracker(mockVehicleLocationFlagRepository),
        mockVehicleRepository
      )
    );
  });

  describe('The updateQuietLocations() method', () => {
    describe('When the vehicle belongs to the user and has telemetry configured', () => {
      let result: UpdateQuietLocationsResult;

      beforeEach(async () => {
        mockVehicleRepository.findOne.mockResolvedValue(buildVehicle());

        result = await service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should look the vehicle up for this user only', () => {
        expect(mockVehicleRepository.findOne).toHaveBeenCalledWith({ where: { userId: fakeUserId, vin: fakeVin } });
      });

      it('should stream the places the user just chose, not the ones stored before', () => {
        expect(mockTelemetryConfigService.patchTelemetryConfig).toHaveBeenCalledWith(
          fakeVin,
          fakeUserId,
          { LocatedAtFavorite: locationField, LocatedAtHome: locationField },
          ['LocatedAtWork']
        );
      });

      it('should forget the place that is no longer streamed', () => {
        expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(fakeVin, [QuietPlace.Work]);
      });

      it('should update only the quiet location settings of this user vehicle', () => {
        expect(mockVehicleRepository.update).toHaveBeenCalledWith({ userId: fakeUserId, vin: fakeVin }, expectedSettings);
      });

      it('should return the saved settings', () => {
        expect(result).toStrictEqual({ ...expectedSettings, success: true });
      });
    });

    describe('When another owner of the vehicle still pauses alerts at work', () => {
      beforeEach(async () => {
        mockVehicleRepository.findOne.mockResolvedValue(buildVehicle());
        mockVehicleRepository.find.mockResolvedValue([buildVehicle(), buildVehicle({ userId: 'user-456' })]);

        await service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should keep streaming the work flag', () => {
        expect(mockTelemetryConfigService.patchTelemetryConfig).toHaveBeenCalledWith(
          fakeVin,
          fakeUserId,
          { LocatedAtFavorite: locationField, LocatedAtHome: locationField, LocatedAtWork: locationField },
          []
        );
      });

      it('should not forget any place', () => {
        expect(mockVehicleLocationFlagRepository.forget).not.toHaveBeenCalled();
      });
    });

    describe('When only break-in monitoring is configured', () => {
      beforeEach(async () => {
        mockVehicleRepository.findOne.mockResolvedValue(buildVehicle({ break_in_monitoring_enabled: true, sentry_mode_monitoring_enabled: false }));

        await service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should stream the location fields', () => {
        expect(mockTelemetryConfigService.patchTelemetryConfig).toHaveBeenCalled();
      });
    });

    describe('When the vehicle has no telemetry configured', () => {
      beforeEach(async () => {
        mockVehicleRepository.findOne.mockResolvedValue(buildVehicle({ sentry_mode_monitoring_enabled: false }));

        await service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should not create a telemetry configuration', () => {
        expect(mockTelemetryConfigService.patchTelemetryConfig).not.toHaveBeenCalled();
      });

      it('should still save the settings', () => {
        expect(mockVehicleRepository.update).toHaveBeenCalledWith({ userId: fakeUserId, vin: fakeVin }, expectedSettings);
      });
    });

    describe('When Tesla rejects the telemetry configuration', () => {
      let act: () => Promise<UpdateQuietLocationsResult>;

      beforeEach(() => {
        mockVehicleRepository.findOne.mockResolvedValue(buildVehicle());
        mockTelemetryConfigService.patchTelemetryConfig.mockResolvedValue(null);
        act = () => service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should throw a bad gateway exception', async () => {
        await expect(act()).rejects.toThrow(BadGatewayException);
      });

      it('should not save the settings', async () => {
        await expect(act()).rejects.toThrow();
        expect(mockVehicleRepository.update).not.toHaveBeenCalled();
      });
    });

    describe('When the vehicle does not belong to the user', () => {
      let result: UpdateQuietLocationsResult;

      beforeEach(async () => {
        mockVehicleRepository.findOne.mockResolvedValue(null);

        result = await service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should return an unsuccessful result', () => {
        expect(result).toStrictEqual({ success: false });
      });

      it('should not push anything to Tesla', () => {
        expect(mockTelemetryConfigService.patchTelemetryConfig).not.toHaveBeenCalled();
      });
    });
  });
});
