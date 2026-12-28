import {
  BadGatewayException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { mock, MockProxy } from 'jest-mock-extended';
import { Repository } from 'typeorm';
import { BreakInMonitoringConfigService } from './break-in-monitoring-config.service';
import { TelemetryConfigService } from './telemetry-config.service';
import { Vehicle } from '../../entities/vehicle.entity';
import { TELEMETRY_CONFIG } from './telemetry-config.constants';
import { LocationFieldsTelemetryPatcher } from './location-fields-telemetry-patcher.service';
import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import {
  VehicleLocationFlagRepositoryRequirements,
  vehicleLocationFlagRepositoryRequirementsSymbol,
} from '../alerts/interfaces/vehicle-location-flag-repository.requirements';
import {
  VehicleOwnerRepositoryRequirements,
  vehicleOwnerRepositoryRequirementsSymbol,
} from '../alerts/interfaces/vehicle-owner-repository.requirements';
import { VehicleLocationTracker } from '../alerts/quiet-locations/vehicle-location-tracker.service';
import { TelemetryConfig } from './telemetry-config.types';
import { VehicleTelemetryConfigLock } from './vehicle-telemetry-config-lock.service';

describe('The BreakInMonitoringConfigService class', () => {
  let service: BreakInMonitoringConfigService;

  let mockTelemetryConfigService: MockProxy<TelemetryConfigService>;
  let mockVehicleRepository: MockProxy<Repository<Vehicle>>;
  let mockVehicleLocationFlagRepository: MockProxy<VehicleLocationFlagRepositoryRequirements>;
  const allLocationFields = ['LocatedAtFavorite', 'LocatedAtHome', 'LocatedAtWork'];
  const breakInFields = ['CenterDisplay', 'ChargePortLatch'];
  const locationField = { interval_seconds: 30, resend_interval_seconds: 3600 };
  const givenStreamedFields = (streamedFields: string[]): TelemetryConfig => {
    const fields = Object.fromEntries(streamedFields.map((field) => [field, { interval_seconds: 30 }]));
    const currentConfig: TelemetryConfig = { config: { ca: 'ca', fields, hostname: 'host' } };
    mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue(currentConfig);

    return currentConfig;
  };

  beforeEach(async () => {
    mockTelemetryConfigService = mock<TelemetryConfigService>();
    mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue({ config: null });
    mockVehicleRepository = mock<Repository<Vehicle>>();
    mockVehicleRepository.find.mockResolvedValue([]);
    mockVehicleLocationFlagRepository = mock<VehicleLocationFlagRepositoryRequirements>();
    const mockConfigLock = mock<VehicleTelemetryConfigLock>();
    mockConfigLock.runExclusive.mockImplementation((_vin, task) => task());

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BreakInMonitoringConfigService,
        LocationFieldsTelemetryPatcher,
        VehicleLocationTracker,
        { provide: vehicleLocationFlagRepositoryRequirementsSymbol, useValue: mockVehicleLocationFlagRepository },
        { provide: vehicleOwnerRepositoryRequirementsSymbol, useValue: mock<VehicleOwnerRepositoryRequirements>() },
        { provide: TelemetryConfigService, useValue: mockTelemetryConfigService },
        { provide: VehicleTelemetryConfigLock, useValue: mockConfigLock },
        { provide: getRepositoryToken(Vehicle), useValue: mockVehicleRepository },
      ],
    }).compile();

    service = module.get<BreakInMonitoringConfigService>(BreakInMonitoringConfigService);
  });

  describe('The toggleBreakInMonitoring() method', () => {
    const vin = 'VIN123';
    const userId = 'user1';

    describe('When vehicle is missing', () => {
      let act: () => Promise<unknown>;

      beforeEach(() => {
        mockVehicleRepository.findOne.mockResolvedValue(null);
        act = async () => await service.toggleBreakInMonitoring(vin, userId, true);
      });

      it('should throw a not found exception', async () => {
        await expect(act()).rejects.toThrow(NotFoundException);
      });

      it('should not push any telemetry configuration', async () => {
        await expect(act()).rejects.toThrow();
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).not.toHaveBeenCalled();
      });
    });

    describe('When enabling monitoring', () => {
      let vehicle: Vehicle;

      beforeEach(() => {
        vehicle = { vin, userId, break_in_monitoring_enabled: false } as Vehicle;
        mockVehicleRepository.findOne.mockResolvedValue(vehicle);
        mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue({ success: true });
      });

      it('should patch to add CenterDisplay with interval', async () => {
        const result = await service.toggleBreakInMonitoring(vin, userId, true);

        const expectedInterval = parseInt(process.env.BREAK_IN_MONITORING_INTERVAL_SECONDS ?? String(TELEMETRY_CONFIG.DEFAULT_BREAK_IN_MONITORING_INTERVAL), 10);
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(
          vin,
          userId,
          { config: null },
          {
            fieldsToDelete: allLocationFields,
            fieldsToUpsert: {
              CenterDisplay: { interval_seconds: expectedInterval },
              ChargePortLatch: { interval_seconds: expectedInterval },
            },
          }
        );
        expect(vehicle.break_in_monitoring_enabled).toBe(true);
        expect(mockVehicleRepository.save).toHaveBeenCalledWith(vehicle);
        expect(result.success).toBe(true);
      });
    });

    describe('When disabling monitoring', () => {
      let vehicle: Vehicle;
      let currentConfig: TelemetryConfig;

      beforeEach(() => {
        vehicle = { vin, userId, break_in_monitoring_enabled: true } as Vehicle;
        mockVehicleRepository.findOne.mockResolvedValue(vehicle);
        mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue({ success: true });
        currentConfig = givenStreamedFields(breakInFields);
      });

      it('should patch to delete CenterDisplay and ChargePortLatch', async () => {
        const result = await service.toggleBreakInMonitoring(vin, userId, false);

        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(vin, userId, currentConfig, {
          fieldsToDelete: [...breakInFields, ...allLocationFields],
          fieldsToUpsert: {},
        });
        expect(vehicle.break_in_monitoring_enabled).toBe(false);
        expect(mockVehicleRepository.save).toHaveBeenCalledWith(vehicle);
        expect(result.success).toBe(true);
      });
    });

    describe('When an owner of the vehicle pauses alerts at home', () => {
      const quietOwner = { userId: 'user2', quiet_at_favorites: false, quiet_at_home: true, quiet_at_work: false, quiet_includes_break_in: false } as Vehicle;

      beforeEach(() => {
        mockVehicleRepository.find.mockResolvedValue([quietOwner]);
        mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue({ success: true });
      });

      describe('When enabling monitoring on a vehicle that streams nothing yet', () => {
        beforeEach(async () => {
          mockVehicleRepository.findOne.mockResolvedValue({ vin, userId, break_in_monitoring_enabled: false } as Vehicle);
          await service.toggleBreakInMonitoring(vin, userId, true);
        });

        it('should stream the home flag with the break-in fields, resent every hour', () => {
          expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(
            vin,
            userId,
            { config: null },
            {
              fieldsToDelete: ['LocatedAtFavorite', 'LocatedAtWork'],
              fieldsToUpsert: expect.objectContaining({ LocatedAtHome: locationField }),
            }
          );
        });

        it('should forget every stored place, since any value kept from an earlier configuration is stale', () => {
          expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(vin, [QuietPlace.Favorite, QuietPlace.Home, QuietPlace.Work]);
        });
      });

      describe('When enabling monitoring on a vehicle that already streams Sentry Mode and the home flag', () => {
        beforeEach(async () => {
          givenStreamedFields(['SentryMode', 'LocatedAtHome']);
          mockVehicleRepository.findOne.mockResolvedValue({ vin, userId, break_in_monitoring_enabled: false } as Vehicle);
          await service.toggleBreakInMonitoring(vin, userId, true);
        });

        it('should keep the stored value of the home flag', () => {
          expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(vin, [QuietPlace.Favorite, QuietPlace.Work]);
        });
      });

      describe('When disabling monitoring while the vehicle still streams Sentry Mode', () => {
        let currentConfig: TelemetryConfig;

        beforeEach(async () => {
          currentConfig = givenStreamedFields(['SentryMode', ...breakInFields, 'LocatedAtHome']);
          mockVehicleRepository.findOne.mockResolvedValue({ vin, userId, break_in_monitoring_enabled: true, sentry_mode_monitoring_enabled: false } as Vehicle);
          await service.toggleBreakInMonitoring(vin, userId, false);
        });

        it('should keep streaming the home flag, whatever the caller own vehicle row says about Sentry monitoring', () => {
          expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(vin, userId, currentConfig, {
            fieldsToDelete: [...breakInFields, 'LocatedAtFavorite', 'LocatedAtWork'],
            fieldsToUpsert: { LocatedAtHome: locationField },
          });
        });

        it('should only forget the places that are not streamed', () => {
          expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(vin, [QuietPlace.Favorite, QuietPlace.Work]);
        });
      });

      describe('When disabling the last monitoring of the vehicle', () => {
        let currentConfig: TelemetryConfig;

        beforeEach(async () => {
          currentConfig = givenStreamedFields([...breakInFields, 'LocatedAtHome']);
          mockVehicleRepository.findOne.mockResolvedValue({ vin, userId, break_in_monitoring_enabled: true, sentry_mode_monitoring_enabled: true } as Vehicle);
          await service.toggleBreakInMonitoring(vin, userId, false);
        });

        it('should remove the location fields too, so no configuration is left with them only', () => {
          expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(vin, userId, currentConfig, {
            fieldsToDelete: [...breakInFields, ...allLocationFields],
            fieldsToUpsert: {},
          });
        });

        it('should forget every stored place', () => {
          expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(vin, [QuietPlace.Favorite, QuietPlace.Home, QuietPlace.Work]);
        });
      });
    });

    describe('When the push is refused by Tesla', () => {
      beforeEach(async () => {
        mockVehicleRepository.findOne.mockResolvedValue({ vin, userId, break_in_monitoring_enabled: true } as Vehicle);
        mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue({ success: false });
        await service.toggleBreakInMonitoring(vin, userId, true).catch(() => undefined);
      });

      it('should keep the stored places', () => {
        expect(mockVehicleLocationFlagRepository.forget).not.toHaveBeenCalled();
      });
    });

    describe('When the current configuration of the vehicle cannot be read', () => {
      let act: () => Promise<unknown>;

      beforeEach(() => {
        mockVehicleRepository.findOne.mockResolvedValue({ vin, userId, break_in_monitoring_enabled: true } as Vehicle);
        mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue(null);
        act = async () => await service.toggleBreakInMonitoring(vin, userId, false);
      });

      it('should throw a bad gateway exception', async () => {
        await expect(act()).rejects.toThrow(BadGatewayException);
      });

      it('should neither push nor delete anything at Tesla', async () => {
        await act().catch(() => undefined);

        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).not.toHaveBeenCalled();
      });

      it('should not persist the vehicle', async () => {
        await act().catch(() => undefined);

        expect(mockVehicleRepository.save).not.toHaveBeenCalled();
      });
    });

    describe('When patch fails', () => {
      let act: () => Promise<unknown>;

      beforeEach(() => {
        const vehicle = { vin, userId, break_in_monitoring_enabled: true } as Vehicle;
        mockVehicleRepository.findOne.mockResolvedValue(vehicle);
        mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue({ success: false });
        act = async () => await service.toggleBreakInMonitoring(vin, userId, true);
      });

      it('should throw a bad gateway exception', async () => {
        await expect(act()).rejects.toThrow(BadGatewayException);
      });

      it('should expose the Tesla push failure message', async () => {
        await expect(act()).rejects.toThrow('Failed to push telemetry configuration to Tesla');
      });

      it('should not persist the vehicle', async () => {
        await expect(act()).rejects.toThrow();
        expect(mockVehicleRepository.save).not.toHaveBeenCalled();
      });
    });

    describe('When an unexpected exception occurs', () => {
      let act: () => Promise<unknown>;

      beforeEach(() => {
        mockVehicleRepository.findOne.mockRejectedValue(new Error('DB error'));
        act = async () => await service.toggleBreakInMonitoring(vin, userId, true);
      });

      it('should throw an internal server error exception', async () => {
        await expect(act()).rejects.toThrow(InternalServerErrorException);
      });

      it('should not leak the underlying error message', async () => {
        await expect(act()).rejects.toThrow('An unexpected error occurred');
      });
    });
  });
});
