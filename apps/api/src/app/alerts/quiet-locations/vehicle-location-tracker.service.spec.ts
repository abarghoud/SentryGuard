import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { mock, MockProxy } from 'jest-mock-extended';

import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { QuietPlace } from '../enums/quiet-place.enum';
import { VehicleLocationFlagRepositoryRequirements } from '../interfaces/vehicle-location-flag-repository.requirements';
import { VehicleOwnerRepositoryRequirements } from '../interfaces/vehicle-owner-repository.requirements';
import { VehicleLocationTracker } from './vehicle-location-tracker.service';

describe('The VehicleLocationTracker class', () => {
  const fakeVin = 'TEST_VIN_123';
  const fakeCreatedAt = '2026-12-19T10:00:00.000Z';
  const buildMessage = (data: Array<{ key: string; value: Record<string, unknown> }>): TelemetryMessage =>
    plainToInstance(TelemetryMessage, { createdAt: fakeCreatedAt, data, isResend: false, vin: fakeVin });
  const atHomeMessage = buildMessage([{ key: 'LocatedAtHome', value: { booleanValue: true } }]);
  const sentryMessage = buildMessage([{ key: 'SentryMode', value: { stringValue: 'Aware' } }]);

  let tracker: VehicleLocationTracker;
  let mockFlagRepository: MockProxy<VehicleLocationFlagRepositoryRequirements>;
  let mockVehicleOwnerRepository: MockProxy<VehicleOwnerRepositoryRequirements>;

  beforeEach(() => {
    mockFlagRepository = mock<VehicleLocationFlagRepositoryRequirements>();
    mockFlagRepository.findByVin.mockResolvedValue([]);
    mockVehicleOwnerRepository = mock<VehicleOwnerRepositoryRequirements>();
    mockVehicleOwnerRepository.findOwnersByVin.mockResolvedValue([{ userId: 'user-1' }]);
    tracker = new VehicleLocationTracker(mockFlagRepository, mockVehicleOwnerRepository);
  });

  describe('The handle() method', () => {
    describe('When the message reports no place', () => {
      beforeEach(async () => {
        await tracker.handle(sentryMessage);
      });

      it('should not store anything', () => {
        expect(mockFlagRepository.record).not.toHaveBeenCalled();
      });

      it('should not look for the owners of the vehicle', () => {
        expect(mockVehicleOwnerRepository.findOwnersByVin).not.toHaveBeenCalled();
      });
    });

    describe('When the message reports the vehicle at home', () => {
      beforeEach(async () => {
        await tracker.handle(atHomeMessage);
      });

      it('should store the place with the time the vehicle observed it', () => {
        expect(mockFlagRepository.record).toHaveBeenCalledWith(fakeVin, { isPresent: true, place: QuietPlace.Home }, new Date(fakeCreatedAt));
      });
    });

    describe('When the vehicle has no owner', () => {
      beforeEach(async () => {
        mockVehicleOwnerRepository.findOwnersByVin.mockResolvedValue([]);

        await tracker.handle(atHomeMessage);
      });

      it('should not store anything', () => {
        expect(mockFlagRepository.record).not.toHaveBeenCalled();
      });
    });

    describe('When storing fails', () => {
      beforeEach(() => {
        mockFlagRepository.record.mockRejectedValue(new Error('DB down'));
      });

      it('should not fail the telemetry message', async () => {
        await expect(tracker.handle(atHomeMessage)).resolves.toBeUndefined();
      });
    });
  });

  describe('The findPresentPlaces() method', () => {
    describe('When the vehicle was last seen at home an hour ago', () => {
      beforeEach(() => {
        mockFlagRepository.findByVin.mockResolvedValue([
          { isPresent: true, observedAt: new Date('2026-12-19T09:00:00.000Z'), place: QuietPlace.Home },
        ]);
      });

      it('should report the vehicle at home', async () => {
        expect(await tracker.findPresentPlaces(sentryMessage)).toStrictEqual([QuietPlace.Home]);
      });
    });

    describe('When the vehicle was last seen at home more than 24 hours ago', () => {
      beforeEach(() => {
        mockFlagRepository.findByVin.mockResolvedValue([
          { isPresent: true, observedAt: new Date('2026-12-18T09:59:00.000Z'), place: QuietPlace.Home },
        ]);
      });

      it('should not report the vehicle at home anymore', async () => {
        expect(await tracker.findPresentPlaces(sentryMessage)).toStrictEqual([]);
      });
    });

    describe('When the stored location cannot be read', () => {
      beforeEach(() => {
        mockFlagRepository.findByVin.mockRejectedValue(new Error('DB down'));
      });

      it('should fall back to what the message itself reports', async () => {
        expect(await tracker.findPresentPlaces(atHomeMessage)).toStrictEqual([QuietPlace.Home]);
      });
    });
  });

  describe('The forget() method', () => {
    describe('When places are forgotten', () => {
      beforeEach(async () => {
        await tracker.forget(fakeVin, [QuietPlace.Home]);
      });

      it('should forget them for the vehicle', () => {
        expect(mockFlagRepository.forget).toHaveBeenCalledWith(fakeVin, [QuietPlace.Home]);
      });
    });

    describe('When there is no place to forget', () => {
      beforeEach(async () => {
        await tracker.forget(fakeVin, []);
      });

      it('should not touch the stored location', () => {
        expect(mockFlagRepository.forget).not.toHaveBeenCalled();
      });
    });

    describe('When forgetting fails', () => {
      beforeEach(() => {
        mockFlagRepository.forget.mockRejectedValue(new Error('DB down'));
      });

      it('should not propagate the error', async () => {
        await expect(tracker.forget(fakeVin, [QuietPlace.Work])).resolves.toBeUndefined();
      });
    });
  });
});
