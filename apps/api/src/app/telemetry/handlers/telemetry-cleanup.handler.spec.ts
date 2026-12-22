import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Not } from 'typeorm';

import { Vehicle } from '../../../entities/vehicle.entity';
import { vehicleLocationFlagRepositoryRequirementsSymbol } from '../../alerts/interfaces/vehicle-location-flag-repository.requirements';
import type { ConsentRevokedEvent } from '../../consent/interfaces/consent-revoked-handler.interface';
import { TelemetryConfigService } from '../telemetry-config.service';
import { TelemetryCleanupHandler } from './telemetry-cleanup.handler';

const mockTelemetryConfigService = {
  deleteTelemetryConfigWithPartnerToken: jest.fn(),
};

const mockVehicleRepository = {
  existsBy: jest.fn(),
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
          provide: getRepositoryToken(Vehicle),
          useValue: mockVehicleRepository,
        },
        {
          provide: vehicleLocationFlagRepositoryRequirementsSymbol,
          useValue: mockVehicleLocationFlagRepository,
        },
      ],
    }).compile();

    handler = module.get<TelemetryCleanupHandler>(TelemetryCleanupHandler);

    jest.clearAllMocks();
    mockVehicleRepository.existsBy.mockResolvedValue(false);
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

    describe('When the revoked user is the only owner of the vehicle', () => {
      const event: ConsentRevokedEvent = {
        userId: 'test-user-id',
        vehicleVins: ['VIN123456789'],
      };

      beforeEach(async () => {
        mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken.mockResolvedValue({
          message: 'Telemetry configuration deleted successfully',
          success: true,
        });
        mockVehicleRepository.existsBy.mockResolvedValue(false);

        await handler.handleConsentRevoked(event);
      });

      it('should look for another owner of the vehicle', () => {
        expect(mockVehicleRepository.existsBy).toHaveBeenCalledWith({
          userId: Not('test-user-id'),
          vin: 'VIN123456789',
        });
      });

      it('should delete the stored location flags of the vehicle', () => {
        expect(mockVehicleLocationFlagRepository.deleteByVin).toHaveBeenCalledWith('VIN123456789');
      });
    });

    describe('When another owner still has the vehicle', () => {
      const event: ConsentRevokedEvent = {
        userId: 'test-user-id',
        vehicleVins: ['VIN123456789'],
      };

      beforeEach(async () => {
        mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken.mockResolvedValue({
          message: 'Telemetry configuration deleted successfully',
          success: true,
        });
        mockVehicleRepository.existsBy.mockResolvedValue(true);

        await handler.handleConsentRevoked(event);
      });

      it('should keep the stored location flags of the vehicle', () => {
        expect(mockVehicleLocationFlagRepository.deleteByVin).not.toHaveBeenCalled();
      });
    });

    describe('When Tesla deletion fails for a vehicle with no other owner', () => {
      const event: ConsentRevokedEvent = {
        userId: 'test-user-id',
        vehicleVins: ['VIN123456789'],
      };

      beforeEach(async () => {
        mockTelemetryConfigService.deleteTelemetryConfigWithPartnerToken.mockRejectedValue(
          new Error('Network error'),
        );
        mockVehicleRepository.existsBy.mockResolvedValue(false);

        await handler.handleConsentRevoked(event);
      });

      it('should still delete the stored location flags of the vehicle', () => {
        expect(mockVehicleLocationFlagRepository.deleteByVin).toHaveBeenCalledWith('VIN123456789');
      });
    });
  });
});
