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
import { VehicleLocationTracker } from '../alerts/quiet-locations/vehicle-location-tracker.service';

describe('The BreakInMonitoringConfigService class', () => {
  let service: BreakInMonitoringConfigService;

  let mockTelemetryConfigService: MockProxy<TelemetryConfigService>;
  let mockVehicleRepository: MockProxy<Repository<Vehicle>>;
  let mockVehicleLocationFlagRepository: MockProxy<VehicleLocationFlagRepositoryRequirements>;
  const allLocationFields = ['LocatedAtFavorite', 'LocatedAtHome', 'LocatedAtWork'];

  beforeEach(async () => {
    mockTelemetryConfigService = mock<TelemetryConfigService>();
    mockVehicleRepository = mock<Repository<Vehicle>>();
    mockVehicleRepository.find.mockResolvedValue([]);
    mockVehicleLocationFlagRepository = mock<VehicleLocationFlagRepositoryRequirements>();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BreakInMonitoringConfigService,
        LocationFieldsTelemetryPatcher,
        VehicleLocationTracker,
        { provide: vehicleLocationFlagRepositoryRequirementsSymbol, useValue: mockVehicleLocationFlagRepository },
        { provide: TelemetryConfigService, useValue: mockTelemetryConfigService },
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
        expect(mockTelemetryConfigService.patchTelemetryConfig).not.toHaveBeenCalled();
      });
    });

    describe('When enabling monitoring', () => {
      let vehicle: Vehicle;

      beforeEach(() => {
        vehicle = { vin, userId, break_in_monitoring_enabled: false } as Vehicle;
        mockVehicleRepository.findOne.mockResolvedValue(vehicle);
        mockTelemetryConfigService.patchTelemetryConfig.mockResolvedValue({ success: true });
      });

      it('should patch to add CenterDisplay with interval', async () => {
        const result = await service.toggleBreakInMonitoring(vin, userId, true);

        const expectedInterval = parseInt(process.env.BREAK_IN_MONITORING_INTERVAL_SECONDS ?? String(TELEMETRY_CONFIG.DEFAULT_BREAK_IN_MONITORING_INTERVAL), 10);
        expect(mockTelemetryConfigService.patchTelemetryConfig).toHaveBeenCalledWith(
          vin,
          userId,
          {
            CenterDisplay: { interval_seconds: expectedInterval },
            ChargePortLatch: { interval_seconds: expectedInterval },
          },
          allLocationFields
        );
        expect(vehicle.break_in_monitoring_enabled).toBe(true);
        expect(mockVehicleRepository.save).toHaveBeenCalledWith(vehicle);
        expect(result.success).toBe(true);
      });
    });

    describe('When disabling monitoring', () => {
      let vehicle: Vehicle;

      beforeEach(() => {
        vehicle = { vin, userId, break_in_monitoring_enabled: true } as Vehicle;
        mockVehicleRepository.findOne.mockResolvedValue(vehicle);
        mockTelemetryConfigService.patchTelemetryConfig.mockResolvedValue({ success: true });
      });

      it('should patch to delete CenterDisplay and ChargePortLatch', async () => {
        const result = await service.toggleBreakInMonitoring(vin, userId, false);

        expect(mockTelemetryConfigService.patchTelemetryConfig).toHaveBeenCalledWith(
          vin,
          userId,
          {},
          ['CenterDisplay', 'ChargePortLatch', ...allLocationFields]
        );
        expect(vehicle.break_in_monitoring_enabled).toBe(false);
        expect(mockVehicleRepository.save).toHaveBeenCalledWith(vehicle);
        expect(result.success).toBe(true);
      });
    });

    describe('When an owner of the vehicle pauses alerts at home', () => {
      const quietOwner = { userId: 'user2', quiet_at_favorites: false, quiet_at_home: true, quiet_at_work: false, quiet_includes_break_in: false } as Vehicle;

      beforeEach(() => {
        mockVehicleRepository.find.mockResolvedValue([quietOwner]);
        mockTelemetryConfigService.patchTelemetryConfig.mockResolvedValue({ success: true });
      });

      describe('When enabling monitoring', () => {
        beforeEach(async () => {
          mockVehicleRepository.findOne.mockResolvedValue({ vin, userId, break_in_monitoring_enabled: false } as Vehicle);
          await service.toggleBreakInMonitoring(vin, userId, true);
        });

        it('should stream the home flag with the break-in fields, resent every hour', () => {
          expect(mockTelemetryConfigService.patchTelemetryConfig).toHaveBeenCalledWith(
            vin,
            userId,
            expect.objectContaining({ LocatedAtHome: { interval_seconds: 30, resend_interval_seconds: 3600 } }),
            ['LocatedAtFavorite', 'LocatedAtWork']
          );
        });

        it('should forget every stored place, since the vehicle reports them again once it gets the configuration', () => {
          expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(vin, [QuietPlace.Favorite, QuietPlace.Home, QuietPlace.Work]);
        });
      });

      describe('When disabling monitoring while Sentry monitoring stays on', () => {
        beforeEach(async () => {
          mockVehicleRepository.findOne.mockResolvedValue({ vin, userId, break_in_monitoring_enabled: true, sentry_mode_monitoring_enabled: true } as Vehicle);
          await service.toggleBreakInMonitoring(vin, userId, false);
        });

        it('should keep streaming the home flag', () => {
          expect(mockTelemetryConfigService.patchTelemetryConfig).toHaveBeenCalledWith(
            vin,
            userId,
            { LocatedAtHome: { interval_seconds: 30, resend_interval_seconds: 3600 } },
            ['CenterDisplay', 'ChargePortLatch', 'LocatedAtFavorite', 'LocatedAtWork']
          );
        });

        it('should only forget the places that are not streamed', () => {
          expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(vin, [QuietPlace.Favorite, QuietPlace.Work]);
        });
      });

      describe('When disabling the last monitoring of the vehicle', () => {
        beforeEach(async () => {
          mockVehicleRepository.findOne.mockResolvedValue({ vin, userId, break_in_monitoring_enabled: true, sentry_mode_monitoring_enabled: false } as Vehicle);
          await service.toggleBreakInMonitoring(vin, userId, false);
        });

        it('should remove the location fields too, so no configuration is left with them only', () => {
          expect(mockTelemetryConfigService.patchTelemetryConfig).toHaveBeenCalledWith(
            vin,
            userId,
            {},
            ['CenterDisplay', 'ChargePortLatch', ...allLocationFields]
          );
        });
      });
    });

    describe('When the push is refused by Tesla', () => {
      beforeEach(async () => {
        mockVehicleRepository.findOne.mockResolvedValue({ vin, userId, break_in_monitoring_enabled: true } as Vehicle);
        mockTelemetryConfigService.patchTelemetryConfig.mockResolvedValue({ success: false });
        await service.toggleBreakInMonitoring(vin, userId, true).catch(() => undefined);
      });

      it('should keep the stored places', () => {
        expect(mockVehicleLocationFlagRepository.forget).not.toHaveBeenCalled();
      });
    });

    describe('When patch fails', () => {
      let act: () => Promise<unknown>;

      beforeEach(() => {
        const vehicle = { vin, userId, break_in_monitoring_enabled: true } as Vehicle;
        mockVehicleRepository.findOne.mockResolvedValue(vehicle);
        mockTelemetryConfigService.patchTelemetryConfig.mockResolvedValue({ success: false });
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
