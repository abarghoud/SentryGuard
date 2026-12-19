import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { mock, MockProxy } from 'jest-mock-extended';
import { Repository } from 'typeorm';

import { Vehicle } from '../../entities/vehicle.entity';
import {
  VehicleLocationFlagRepositoryRequirements,
  vehicleLocationFlagRepositoryRequirementsSymbol,
} from '../alerts/interfaces/vehicle-location-flag-repository.requirements';
import { VehicleLocationTracker } from '../alerts/quiet-locations/vehicle-location-tracker.service';
import { LocationFieldsTelemetryPatcher } from './location-fields-telemetry-patcher.service';
import { SentryModeConfigService } from './sentry-mode-config.service';
import { TELEMETRY_CONFIG } from './telemetry-config.constants';
import { TelemetryConfigService } from './telemetry-config.service';
import { ConfigureTelemetryResult } from './telemetry-config.types';

describe('The SentryModeConfigService class', () => {
  const vin = 'VIN123';
  const userId = 'user1';
  const sentryModeField = { SentryMode: { interval_seconds: TELEMETRY_CONFIG.DEFAULT_SENTRY_MODE_INTERVAL } };

  let service: SentryModeConfigService;
  let mockTelemetryConfigService: MockProxy<TelemetryConfigService>;
  let mockVehicleRepository: MockProxy<Repository<Vehicle>>;

  beforeEach(async () => {
    mockTelemetryConfigService = mock<TelemetryConfigService>();
    mockVehicleRepository = mock<Repository<Vehicle>>();
    mockVehicleRepository.find.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SentryModeConfigService,
        LocationFieldsTelemetryPatcher,
        VehicleLocationTracker,
        { provide: vehicleLocationFlagRepositoryRequirementsSymbol, useValue: mock<VehicleLocationFlagRepositoryRequirements>() },
        { provide: TelemetryConfigService, useValue: mockTelemetryConfigService },
        { provide: getRepositoryToken(Vehicle), useValue: mockVehicleRepository },
      ],
    }).compile();

    service = module.get<SentryModeConfigService>(SentryModeConfigService);
  });

  describe('The configureTelemetry() method', () => {
    describe('When patch is successful', () => {
      let result: ConfigureTelemetryResult | null;

      beforeEach(async () => {
        mockTelemetryConfigService.patchTelemetryConfig.mockResolvedValue({ success: true });

        result = await service.configureTelemetry(vin, userId);
      });

      it('should stream SentryMode and no location field when no owner uses a quiet location', () => {
        expect(mockTelemetryConfigService.patchTelemetryConfig).toHaveBeenCalledWith(vin, userId, sentryModeField, [
          'LocatedAtFavorite',
          'LocatedAtHome',
          'LocatedAtWork',
        ]);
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
        mockTelemetryConfigService.patchTelemetryConfig.mockResolvedValue({ success: true });
        mockVehicleRepository.find.mockResolvedValue([
          { userId, quiet_at_favorites: false, quiet_at_home: true, quiet_at_work: false } as Vehicle,
          { userId: 'user2', quiet_at_favorites: true, quiet_at_home: false, quiet_at_work: false } as Vehicle,
        ]);

        await service.configureTelemetry(vin, userId);
      });

      it('should stream the place of every owner, resent every hour', () => {
        const locationField = { interval_seconds: TELEMETRY_CONFIG.DEFAULT_SENTRY_MODE_INTERVAL, resend_interval_seconds: 3600 };

        expect(mockTelemetryConfigService.patchTelemetryConfig).toHaveBeenCalledWith(
          vin,
          userId,
          { ...sentryModeField, LocatedAtFavorite: locationField, LocatedAtHome: locationField },
          ['LocatedAtWork']
        );
      });
    });

    describe('When patch fails', () => {
      let result: ConfigureTelemetryResult | null;

      beforeEach(async () => {
        mockTelemetryConfigService.patchTelemetryConfig.mockResolvedValue({ success: false });

        result = await service.configureTelemetry(vin, userId);
      });

      it('should not update vehicle telemetry status', () => {
        expect(mockTelemetryConfigService.updateVehicleTelemetryStatus).not.toHaveBeenCalled();
      });

      it('should return the failure', () => {
        expect(result).toEqual({ success: false });
      });
    });
  });
});
