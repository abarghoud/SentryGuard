import { Test, TestingModule } from '@nestjs/testing';

import { vehicleLocationFlagRepositoryRequirementsSymbol } from '../../alerts/interfaces/vehicle-location-flag-repository.requirements';
import { vehicleOwnerRepositoryRequirementsSymbol } from '../../alerts/interfaces/vehicle-owner-repository.requirements';
import type { ConsentRevokedEvent } from '../../consent/interfaces/consent-revoked-handler.interface';
import { TelemetryConfigService } from '../telemetry-config.service';
import { TelemetryCleanupHandler } from './telemetry-cleanup.handler';

const mockTelemetryConfigService = {
  deleteTelemetryConfigWithPartnerToken: jest.fn(),
};

const mockVehicleOwnerRepository = {
  findOwnersByVin: jest.fn(),
};

const mockVehicleLocationFlagRepository = {
  deleteByVin: jest.fn(),
};

describe('The TelemetryCleanupHandler class', () => {
  let handler: TelemetryCleanupHandler;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TelemetryCleanupHandler,
        {
          provide: TelemetryConfigService,
          useValue: mockTelemetryConfigService,
        },
        {
          provide: vehicleOwnerRepositoryRequirementsSymbol,
          useValue: mockVehicleOwnerRepository,
        },
        {
          provide: vehicleLocationFlagRepositoryRequirementsSymbol,
          useValue: mockVehicleLocationFlagRepository,
        },
      ],
    }).compile();

    handler = module.get<TelemetryCleanupHandler>(TelemetryCleanupHandler);

    jest.clearAllMocks();
    mockVehicleOwnerRepository.findOwnersByVin.mockResolvedValue([]);
    mockVehicleLocationFlagRepository.deleteByVin.mockResolvedValue(undefined);
  });

  describe('The handleConsentRevoked() method', () => {
    describe('When event has multiple vehicles', () => {
      const event: ConsentRevokedEvent = {
        userId: 'test-user-id',
        vehicleVins: ['VIN123456789', 'VIN987654321'],
      };

      beforeEach(async () => {
        mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken.mockResolvedValue(
          {
            success: true,
            message: 'Telemetry configuration deleted successfully',
          },
        );

        await handler.handleConsentRevoked(event);
      });

      it('should delete telemetry config for each vehicle', () => {
        expect(
          mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken,
        ).toHaveBeenCalledTimes(2);
      });

      it('should delete telemetry config for first vehicle', () => {
        expect(
          mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken,
        ).toHaveBeenCalledWith('VIN123456789');
      });

      it('should delete telemetry config for second vehicle', () => {
        expect(
          mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken,
        ).toHaveBeenCalledWith('VIN987654321');
      });
    });

    describe('When event has no vehicles', () => {
      const event: ConsentRevokedEvent = {
        userId: 'test-user-id',
        vehicleVins: [],
      };

      beforeEach(async () => {
        await handler.handleConsentRevoked(event);
      });

      it('should not call deleteTelemetryConfigWithPartnerToken', () => {
        expect(
          mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken,
        ).not.toHaveBeenCalled();
      });
    });

    describe('When telemetry deletion fails for some vehicles', () => {
      const event: ConsentRevokedEvent = {
        userId: 'test-user-id',
        vehicleVins: ['VIN123456789', 'VIN987654321'],
      };

      beforeEach(async () => {
        mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken
          .mockResolvedValueOnce({
            success: true,
            message: 'Telemetry configuration deleted successfully',
          })
          .mockResolvedValueOnce({
            success: false,
            message: 'Failed to delete telemetry config',
          });

        await handler.handleConsentRevoked(event);
      });

      it('should still attempt to delete all vehicles', () => {
        expect(
          mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken,
        ).toHaveBeenCalledTimes(2);
      });
    });

    describe('When telemetry deletion throws error', () => {
      const event: ConsentRevokedEvent = {
        userId: 'test-user-id',
        vehicleVins: ['VIN123456789'],
      };

      beforeEach(async () => {
        mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken.mockRejectedValue(
          new Error('Network error'),
        );

        await handler.handleConsentRevoked(event);
      });

      it('should not throw and complete gracefully', () => {
        expect(
          mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken,
        ).toHaveBeenCalledWith('VIN123456789');
      });
    });

    describe('When the telemetry configurations are deleted', () => {
      const event: ConsentRevokedEvent = {
        userId: 'test-user-id',
        vehicleVins: ['VIN123456789'],
      };

      beforeEach(async () => {
        mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken.mockResolvedValue({
          message: 'Telemetry configuration deleted successfully',
          success: true,
        });

        await handler.handleConsentRevoked(event);
      });

      it('should keep the stored location flags until the account is deleted', () => {
        expect(mockVehicleLocationFlagRepository.deleteByVin).not.toHaveBeenCalled();
      });
    });
  });

  describe('The handleAccountDeleted() method', () => {
    const event: ConsentRevokedEvent = {
      userId: 'test-user-id',
      vehicleVins: ['VIN123456789', 'VIN987654321'],
    };

    describe('When no owner is left for the vehicles', () => {
      beforeEach(async () => {
        await handler.handleAccountDeleted(event);
      });

      it('should look for the owners of each vehicle', () => {
        expect(mockVehicleOwnerRepository.findOwnersByVin).toHaveBeenCalledWith('VIN987654321');
      });

      it('should delete the stored location flags of the first vehicle', () => {
        expect(mockVehicleLocationFlagRepository.deleteByVin).toHaveBeenCalledWith('VIN123456789');
      });

      it('should delete the stored location flags of the second vehicle', () => {
        expect(mockVehicleLocationFlagRepository.deleteByVin).toHaveBeenCalledWith('VIN987654321');
      });
    });

    describe('When another owner still has the vehicles', () => {
      beforeEach(async () => {
        mockVehicleOwnerRepository.findOwnersByVin.mockResolvedValue([{ userId: 'co-owner-id' }]);

        await handler.handleAccountDeleted(event);
      });

      it('should keep the stored location flags', () => {
        expect(mockVehicleLocationFlagRepository.deleteByVin).not.toHaveBeenCalled();
      });
    });

    describe('When the flags of one vehicle cannot be deleted', () => {
      beforeEach(async () => {
        mockVehicleLocationFlagRepository.deleteByVin.mockRejectedValueOnce(new Error('Database unavailable'));

        await handler.handleAccountDeleted(event);
      });

      it('should still delete the flags of the other vehicle', () => {
        expect(mockVehicleLocationFlagRepository.deleteByVin).toHaveBeenCalledWith('VIN987654321');
      });
    });
  });
});
