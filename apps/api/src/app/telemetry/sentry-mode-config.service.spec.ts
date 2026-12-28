import { NotFoundException } from '@nestjs/common';
import { mock, MockProxy } from 'jest-mock-extended';
import { Repository } from 'typeorm';

import { Vehicle } from '../../entities/vehicle.entity';
import { QuietPlace } from '../alerts/enums/quiet-place.enum';
import { VehicleLocationFlagRepositoryRequirements } from '../alerts/interfaces/vehicle-location-flag-repository.requirements';
import { VehicleOwnerRepositoryRequirements } from '../alerts/interfaces/vehicle-owner-repository.requirements';
import { VehicleLocationTracker } from '../alerts/quiet-locations/vehicle-location-tracker.service';
import { LocationFieldsTelemetryPatcher } from './location-fields-telemetry-patcher.service';
import { SentryModeConfigService } from './sentry-mode-config.service';
import { TELEMETRY_CONFIG } from './telemetry-config.constants';
import { TelemetryConfigService } from './telemetry-config.service';
import { ConfigureTelemetryResult, DeleteTelemetryConfigResponse, TelemetryConfig } from './telemetry-config.types';
import { VehicleTelemetryConfigLock } from './vehicle-telemetry-config-lock.service';

describe('The SentryModeConfigService class', () => {
  const vin = 'VIN123';
  const userId = 'user1';
  const sentryModeField = { SentryMode: { interval_seconds: TELEMETRY_CONFIG.DEFAULT_SENTRY_MODE_INTERVAL } };
  const locationField = { interval_seconds: TELEMETRY_CONFIG.DEFAULT_SENTRY_MODE_INTERVAL, resend_interval_seconds: 3600 };
  const allLocationFields = ['LocatedAtFavorite', 'LocatedAtHome', 'LocatedAtWork'];
  const noConfig: TelemetryConfig = { config: null };

  let service: SentryModeConfigService;
  let patcher: LocationFieldsTelemetryPatcher;
  let mockTelemetryConfigService: MockProxy<TelemetryConfigService>;
  let mockVehicleRepository: MockProxy<Repository<Vehicle>>;
  let mockVehicleLocationFlagRepository: MockProxy<VehicleLocationFlagRepositoryRequirements>;
  let mockConfigLock: MockProxy<VehicleTelemetryConfigLock>;

  beforeEach(() => {
    mockTelemetryConfigService = mock<TelemetryConfigService>();
    mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue(noConfig);
    mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue({ success: true });
    mockVehicleRepository = mock<Repository<Vehicle>>();
    mockVehicleRepository.find.mockResolvedValue([]);
    mockVehicleRepository.existsBy.mockResolvedValue(true);
    mockVehicleLocationFlagRepository = mock<VehicleLocationFlagRepositoryRequirements>();
    mockConfigLock = mock<VehicleTelemetryConfigLock>();
    mockConfigLock.runExclusive.mockImplementation((_vin, task) => task());
    patcher = new LocationFieldsTelemetryPatcher(
      mockTelemetryConfigService,
      new VehicleLocationTracker(mockVehicleLocationFlagRepository, mock<VehicleOwnerRepositoryRequirements>()),
      mockConfigLock,
      mockVehicleRepository
    );
    jest.spyOn(patcher, 'patch');
    service = new SentryModeConfigService(mockTelemetryConfigService, patcher, mockVehicleRepository);
  });

  describe('The configureTelemetry() method', () => {
    describe('When the vehicle streams nothing yet and no owner uses a quiet location', () => {
      let result: ConfigureTelemetryResult | null;

      beforeEach(async () => {
        result = await service.configureTelemetry(vin, userId);
      });

      it('should stream SentryMode and no location field', () => {
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(vin, userId, noConfig, {
          fieldsToDelete: allLocationFields,
          fieldsToUpsert: sentryModeField,
        });
      });

      it('should change the configuration of this vehicle exclusively', () => {
        expect(mockConfigLock.runExclusive).toHaveBeenCalledWith(vin, expect.any(Function));
      });

      it('should forget every stored place, since monitoring is starting', () => {
        expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(vin, [QuietPlace.Favorite, QuietPlace.Home, QuietPlace.Work]);
      });

      it('should update vehicle telemetry status', () => {
        expect(mockTelemetryConfigService.updateVehicleTelemetryStatus).toHaveBeenCalledWith(userId, vin, true);
      });

      it('should return the push result', () => {
        expect(result).toEqual({ success: true });
      });
    });

    describe('When owners of the vehicle pause alerts at different places', () => {
      beforeEach(async () => {
        mockVehicleRepository.find.mockResolvedValue([
          { userId, quiet_at_favorites: false, quiet_at_home: true, quiet_at_work: false } as Vehicle,
          { userId: 'user2', quiet_at_favorites: true, quiet_at_home: false, quiet_at_work: false } as Vehicle,
        ]);

        await service.configureTelemetry(vin, userId);
      });

      it('should stream the place of every owner, resent every hour', () => {
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(vin, userId, noConfig, {
          fieldsToDelete: ['LocatedAtWork'],
          fieldsToUpsert: { ...sentryModeField, LocatedAtFavorite: locationField, LocatedAtHome: locationField },
        });
      });
    });

    describe('When another owner already enabled Sentry monitoring on this vehicle', () => {
      beforeEach(async () => {
        const monitoredConfig: TelemetryConfig = {
          config: { ca: 'ca', fields: { ...sentryModeField, LocatedAtHome: locationField }, hostname: 'host' },
        };
        mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue(monitoredConfig);
        mockVehicleRepository.find.mockResolvedValue([
          { userId: 'user2', quiet_at_favorites: false, quiet_at_home: true, quiet_at_work: false } as Vehicle,
        ]);

        await service.configureTelemetry(vin, userId);
      });

      it('should keep the stored value of the place that is still streamed', () => {
        expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(vin, [QuietPlace.Favorite, QuietPlace.Work]);
      });
    });

    describe('When the current configuration of the vehicle cannot be read', () => {
      let result: ConfigureTelemetryResult | null;

      beforeEach(async () => {
        mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue(null);

        result = await service.configureTelemetry(vin, userId);
      });

      it('should fail', () => {
        expect(result).toBeNull();
      });

      it('should not push anything to Tesla', () => {
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).not.toHaveBeenCalled();
      });

      it('should not update vehicle telemetry status', () => {
        expect(mockTelemetryConfigService.updateVehicleTelemetryStatus).not.toHaveBeenCalled();
      });
    });

    describe('When reading the current configuration throws', () => {
      let result: ConfigureTelemetryResult | null;

      beforeEach(async () => {
        mockTelemetryConfigService.checkTelemetryConfig.mockRejectedValue(new Error('Token revoked'));

        result = await service.configureTelemetry(vin, userId);
      });

      it('should fail without pushing anything', () => {
        expect(result).toBeNull();
      });
    });

    describe('When the push fails', () => {
      let result: ConfigureTelemetryResult | null;

      beforeEach(async () => {
        mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue({ success: false });

        result = await service.configureTelemetry(vin, userId);
      });

      it('should not update vehicle telemetry status', () => {
        expect(mockTelemetryConfigService.updateVehicleTelemetryStatus).not.toHaveBeenCalled();
      });

      it('should keep the stored places', () => {
        expect(mockVehicleLocationFlagRepository.forget).not.toHaveBeenCalled();
      });

      it('should return the failure', () => {
        expect(result).toEqual({ success: false });
      });
    });

    describe('When the vehicle does not belong to the user', () => {
      let act: () => Promise<ConfigureTelemetryResult | null>;

      beforeEach(() => {
        mockVehicleRepository.existsBy.mockResolvedValue(false);
        act = async () => await service.configureTelemetry(vin, userId);
      });

      it('should reject with NotFoundException', async () => {
        await expect(act()).rejects.toThrow(NotFoundException);
      });

      it('should not call the patcher', async () => {
        await act().catch(() => undefined);

        expect(patcher.patch).not.toHaveBeenCalled();
      });
    });
  });

  describe('The removeTelemetry() method', () => {
    const quietOwner = { userId: 'user2', quiet_at_favorites: false, quiet_at_home: true, quiet_at_work: false, quiet_includes_break_in: false } as Vehicle;
    const givenStreamedFields = (streamedFields: string[]): TelemetryConfig => {
      const fields = Object.fromEntries(streamedFields.map((field) => [field, { interval_seconds: 30 }]));
      const currentConfig: TelemetryConfig = { config: { ca: 'ca', fields, hostname: 'host' } };
      mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue(currentConfig);

      return currentConfig;
    };

    beforeEach(() => {
      mockVehicleRepository.find.mockResolvedValue([quietOwner]);
    });

    describe('When Sentry Mode is the only monitoring of the vehicle', () => {
      let currentConfig: TelemetryConfig;
      let result: DeleteTelemetryConfigResponse;

      beforeEach(async () => {
        currentConfig = givenStreamedFields(['SentryMode', 'LocatedAtHome']);

        result = await service.removeTelemetry(vin, userId);
      });

      it('should remove SentryMode and the location fields, so no configuration is left with them only', () => {
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(vin, userId, currentConfig, {
          fieldsToDelete: ['SentryMode', ...allLocationFields],
          fieldsToUpsert: {},
        });
      });

      it('should change the configuration of this vehicle exclusively', () => {
        expect(mockConfigLock.runExclusive).toHaveBeenCalledWith(vin, expect.any(Function));
      });

      it('should forget every stored place', () => {
        expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(vin, [QuietPlace.Favorite, QuietPlace.Home, QuietPlace.Work]);
      });

      it('should update vehicle telemetry status', () => {
        expect(mockTelemetryConfigService.updateVehicleTelemetryStatus).toHaveBeenCalledWith(userId, vin, false);
      });

      it('should report the removal', () => {
        expect(result).toStrictEqual({ message: 'Telemetry configuration deleted successfully', success: true });
      });
    });

    describe('When the vehicle still streams break-in fields, whoever enabled them', () => {
      let currentConfig: TelemetryConfig;

      beforeEach(async () => {
        currentConfig = givenStreamedFields(['SentryMode', 'CenterDisplay', 'ChargePortLatch', 'LocatedAtHome']);

        await service.removeTelemetry(vin, userId);
      });

      it('should only remove SentryMode and keep streaming the place of the owner', () => {
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).toHaveBeenCalledWith(vin, userId, currentConfig, {
          fieldsToDelete: ['SentryMode', 'LocatedAtFavorite', 'LocatedAtWork'],
          fieldsToUpsert: { LocatedAtHome: locationField },
        });
      });

      it('should keep the stored value of the place that is still streamed', () => {
        expect(mockVehicleLocationFlagRepository.forget).toHaveBeenCalledWith(vin, [QuietPlace.Favorite, QuietPlace.Work]);
      });
    });

    describe('When the vehicle has no configuration', () => {
      let result: DeleteTelemetryConfigResponse;

      beforeEach(async () => {
        result = await service.removeTelemetry(vin, userId);
      });

      it('should not send anything to Tesla', () => {
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).not.toHaveBeenCalled();
      });

      it('should update vehicle telemetry status', () => {
        expect(mockTelemetryConfigService.updateVehicleTelemetryStatus).toHaveBeenCalledWith(userId, vin, false);
      });

      it('should report the removal', () => {
        expect(result.success).toBe(true);
      });
    });

    describe('When the current configuration of the vehicle cannot be read', () => {
      let result: DeleteTelemetryConfigResponse;

      beforeEach(async () => {
        mockTelemetryConfigService.checkTelemetryConfig.mockResolvedValue(null);

        result = await service.removeTelemetry(vin, userId);
      });

      it('should fail', () => {
        expect(result).toStrictEqual({ message: 'Error deleting telemetry configuration', success: false });
      });

      it('should neither push nor delete anything at Tesla, so the other monitoring of the vehicle is left untouched', () => {
        expect(mockTelemetryConfigService.applyTelemetryFieldPatch).not.toHaveBeenCalled();
      });

      it('should not update vehicle telemetry status', () => {
        expect(mockTelemetryConfigService.updateVehicleTelemetryStatus).not.toHaveBeenCalled();
      });
    });

    describe('When Tesla refuses the change', () => {
      let result: DeleteTelemetryConfigResponse;

      beforeEach(async () => {
        givenStreamedFields(['SentryMode']);
        mockTelemetryConfigService.applyTelemetryFieldPatch.mockResolvedValue(null);

        result = await service.removeTelemetry(vin, userId);
      });

      it('should fail', () => {
        expect(result.success).toBe(false);
      });

      it('should not update vehicle telemetry status', () => {
        expect(mockTelemetryConfigService.updateVehicleTelemetryStatus).not.toHaveBeenCalled();
      });
    });

    describe('When the vehicle does not belong to the user', () => {
      let act: () => Promise<DeleteTelemetryConfigResponse>;

      beforeEach(() => {
        mockVehicleRepository.existsBy.mockResolvedValue(false);
        act = async () => await service.removeTelemetry(vin, userId);
      });

      it('should reject with NotFoundException', async () => {
        await expect(act()).rejects.toThrow(NotFoundException);
      });

      it('should not call the patcher', async () => {
        await act().catch(() => undefined);

        expect(patcher.patch).not.toHaveBeenCalled();
      });
    });
  });
});
