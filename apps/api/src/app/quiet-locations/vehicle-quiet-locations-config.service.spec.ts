import { BadGatewayException, NotFoundException } from '@nestjs/common';
import { mock, MockProxy } from 'jest-mock-extended';
import { Repository } from 'typeorm';

import { Vehicle } from '../../entities/vehicle.entity';
import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import { VehicleLocationFlagRepositoryRequirements } from '../alerts/interfaces/vehicle-location-flag-repository.requirements';
import { VehicleOwnerRepositoryRequirements } from '../alerts/interfaces/vehicle-owner-repository.requirements';
import { VehicleLocationTracker } from '../alerts/quiet-locations/vehicle-location-tracker.service';
import { LocationFieldsTelemetryPatcher } from '../telemetry/location-fields-telemetry-patcher.service';
import { TelemetryConfigService } from '../telemetry/telemetry-config.service';
import { TelemetryConfig } from '../telemetry/telemetry-config.types';
import { VehicleTelemetryConfigLock } from '../telemetry/vehicle-telemetry-config-lock.service';
import { UpdateQuietLocationsResult } from './quiet-locations.types';
import { UpdateQuietLocationsDto } from './update-quiet-locations.dto';
import { VehicleQuietLocationsConfigService } from './vehicle-quiet-locations-config.service';

describe('The VehicleQuietLocationsConfigService class', () => {
  const fakeUserId = 'user-123';
  const fakeVin = 'VIN123';
  const fakeDto: UpdateQuietLocationsDto = { favorites: true, home: true, includeBreakIn: true, work: false };
  const expectedSettings = { quiet_at_favorites: true, quiet_at_home: true, quiet_at_work: false, quiet_includes_break_in: true };
  const locationField = { interval_seconds: 30, resend_interval_seconds: 3600 };
  const monitoredConfig: TelemetryConfig = {
    config: { ca: 'ca', fields: { SentryMode: { interval_seconds: 30 }, LocatedAtWork: locationField }, hostname: 'host' },
  };
  const buildVehicle = (overrides: Partial<Vehicle> = {}): Vehicle =>
    ({
      quiet_at_favorites: false,
      quiet_at_home: false,
      quiet_at_work: true,
      quiet_includes_break_in: false,
      userId: fakeUserId,
      vin: fakeVin,
      ...overrides,
    }) as Vehicle;

  let mockVehicleRepository: MockProxy<Repository<Vehicle>>;
  let mockTelemetryConfigService: MockProxy<TelemetryConfigService>;
  let mockVehicleLocationFlagRepository: MockProxy<VehicleLocationFlagRepositoryRequirements>;
  let mockConfigLock: MockProxy<VehicleTelemetryConfigLock>;
  let service: VehicleQuietLocationsConfigService;

  beforeEach(() => {
    mockVehicleRepository = mock<Repository<Vehicle>>();
    mockVehicleRepository.find.mockResolvedValue([buildVehicle()]);
    mockVehicleRepository.findOne.mockResolvedValue(buildVehicle());
    mockTelemetryConfigService = mock<TelemetryConfigService>();
    mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue(monitoredConfig);
    mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue({ success: true });
    mockVehicleLocationFlagRepository = mock<VehicleLocationFlagRepositoryRequirements>();
    mockConfigLock = mock<VehicleTelemetryConfigLock>();
    mockConfigLock.runExclusive.mockImplementation((_vin, task) => task());
    const patcher = new LocationFieldsTelemetryPatcher(
      mockTelemetryConfigService,
      new VehicleLocationTracker(mockVehicleLocationFlagRepository, mock<VehicleOwnerRepositoryRequirements>()),
      mockConfigLock,
      mockVehicleRepository
    );
    service = new VehicleQuietLocationsConfigService(mockVehicleRepository, patcher);
  });

  describe('The updateQuietLocations() method', () => {
    describe('When the vehicle belongs to the user and is monitored', () => {
      let result: UpdateQuietLocationsResult;

      beforeEach(async () => {
        result = await service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should look the vehicle up for this user only', () => {
        expect(mockVehicleRepository.findOne).toHaveBeenCalledWith({ where: { userId: fakeUserId, vin: fakeVin } });
      });

      it('should stream the places the user just chose, not the ones stored before', () => {
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(fakeVin, fakeUserId, monitoredConfig, {
          fieldsToDelete: ['LocatedAtWork'],
          fieldsToUpsert: { LocatedAtFavorite: locationField, LocatedAtHome: locationField },
        });
      });

      it('should forget the place that is no longer streamed', () => {
        expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(fakeVin, [QuietPlace.Work]);
      });

      it('should update only the quiet location settings of this user vehicle', () => {
        expect(mockVehicleRepository.update).toHaveBeenCalledWith({ userId: fakeUserId, vin: fakeVin }, expectedSettings);
      });

      it('should push and save while holding the lock of the vehicle, so two owners never overwrite each other', () => {
        expect(mockConfigLock.runExclusive).toHaveBeenCalledWith(fakeVin, expect.any(Function));
      });

      it('should return the saved settings', () => {
        expect(result).toStrictEqual({ ...expectedSettings, success: true });
      });
    });

    describe('When another owner of the vehicle still pauses alerts at work', () => {
      beforeEach(async () => {
        mockVehicleRepository.find.mockResolvedValue([buildVehicle(), buildVehicle({ userId: 'user-456' })]);

        await service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should keep streaming the work flag', () => {
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(fakeVin, fakeUserId, monitoredConfig, {
          fieldsToDelete: [],
          fieldsToUpsert: { LocatedAtFavorite: locationField, LocatedAtHome: locationField, LocatedAtWork: locationField },
        });
      });

      it('should not forget any place', () => {
        expect(mockVehicleLocationFlagRepository.forget).not.toHaveBeenCalled();
      });
    });

    describe('When the vehicle has no telemetry configured', () => {
      beforeEach(async () => {
        mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue({ config: null });

        await service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should not create a telemetry configuration', () => {
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).not.toHaveBeenCalled();
      });

      it('should still save the settings', () => {
        expect(mockVehicleRepository.update).toHaveBeenCalledWith({ userId: fakeUserId, vin: fakeVin }, expectedSettings);
      });
    });

    describe('When the current configuration of the vehicle cannot be read', () => {
      let act: () => Promise<UpdateQuietLocationsResult>;

      beforeEach(() => {
        mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue(null);
        act = () => service.updateQuietLocations(fakeUserId, fakeVin, { favorites: false, home: false, includeBreakIn: false, work: false });
      });

      it('should throw a bad gateway exception', async () => {
        await expect(act()).rejects.toThrow(BadGatewayException);
      });

      it('should neither push nor delete anything at Tesla, so the monitoring of the vehicle is left untouched', async () => {
        await act().catch(() => undefined);

        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).not.toHaveBeenCalled();
      });

      it('should not save the settings', async () => {
        await act().catch(() => undefined);

        expect(mockVehicleRepository.update).not.toHaveBeenCalled();
      });
    });

    describe('When Tesla rejects the telemetry configuration', () => {
      let act: () => Promise<UpdateQuietLocationsResult>;

      beforeEach(() => {
        mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue(null);
        act = () => service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should throw a bad gateway exception', async () => {
        await expect(act()).rejects.toThrow(BadGatewayException);
      });

      it('should not save the settings', async () => {
        await act().catch(() => undefined);

        expect(mockVehicleRepository.update).not.toHaveBeenCalled();
      });

      it('should keep the stored places, since the vehicle still streams them', async () => {
        await act().catch(() => undefined);

        expect(mockVehicleLocationFlagRepository.forget).not.toHaveBeenCalled();
      });
    });

    describe('When the answer of Tesla is lost although the configuration was applied', () => {
      const appliedConfig: TelemetryConfig = {
        config: {
          ca: 'ca',
          fields: { SentryMode: { interval_seconds: 30 }, LocatedAtFavorite: locationField, LocatedAtHome: locationField },
          hostname: 'host',
        },
      };
      let result: UpdateQuietLocationsResult;

      beforeEach(async () => {
        mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue(null);
        mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValueOnce(monitoredConfig).mockResolvedValueOnce(appliedConfig);

        result = await service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should read the configuration again to learn what Tesla holds', () => {
        expect(mockTelemetryConfigService.checkTelemetryConfig).toHaveBeenCalledTimes(2);
      });

      it('should save the settings the vehicle already follows', () => {
        expect(mockVehicleRepository.update).toHaveBeenCalledWith({ userId: fakeUserId, vin: fakeVin }, expectedSettings);
      });

      it('should forget the place that is no longer streamed', () => {
        expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(fakeVin, [QuietPlace.Work]);
      });

      it('should return the saved settings', () => {
        expect(result).toStrictEqual({ ...expectedSettings, success: true });
      });
    });

    describe('When the answer of Tesla is lost and the configuration cannot be read again', () => {
      let act: () => Promise<UpdateQuietLocationsResult>;

      beforeEach(() => {
        mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue(null);
        mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValueOnce(monitoredConfig).mockResolvedValueOnce(null);
        act = () => service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should throw a bad gateway exception', async () => {
        await expect(act()).rejects.toThrow(BadGatewayException);
      });

      it('should not save the settings', async () => {
        await act().catch(() => undefined);

        expect(mockVehicleRepository.update).not.toHaveBeenCalled();
      });

      it('should forget the place the vehicle may have stopped streaming, so a stale value never pauses an alert', async () => {
        await act().catch(() => undefined);

        expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(fakeVin, [QuietPlace.Work]);
      });
    });

    describe('When the vehicle does not belong to the user', () => {
      let act: () => Promise<UpdateQuietLocationsResult>;

      beforeEach(() => {
        mockVehicleRepository.findOne.mockResolvedValue(null);

        act = async () => await service.updateQuietLocations(fakeUserId, fakeVin, fakeDto);
      });

      it('should answer that the vehicle is not found', async () => {
        await expect(act()).rejects.toThrow(NotFoundException);
      });

      it('should not read anything from Tesla', async () => {
        await act().catch(() => undefined);

        expect(mockTelemetryConfigService.checkTelemetryConfig).not.toHaveBeenCalled();
      });

      it('should not save any setting', async () => {
        await act().catch(() => undefined);

        expect(mockVehicleRepository.update).not.toHaveBeenCalled();
      });
    });
  });
});
