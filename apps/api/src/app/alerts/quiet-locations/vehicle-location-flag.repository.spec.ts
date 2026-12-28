import { mock, MockProxy } from 'jest-mock-extended';
import { In, InsertQueryBuilder, LessThan, Repository, SelectQueryBuilder } from 'typeorm';

import { VehicleLocationFlag } from '../../../entities/vehicle-location-flag.entity';
import { QuietPlace } from '../enums/quiet-place.enum';
import { StoredPlaceFlag } from './quiet-location.types';
import { VehicleLocationFlagRepository } from './vehicle-location-flag.repository';

describe('The VehicleLocationFlagRepository class', () => {
  const fakeVin = 'TEST_VIN_123';
  const fakeObservedAt = new Date('2026-12-19T10:00:00.000Z');

  let repository: VehicleLocationFlagRepository;
  let mockFlagRepository: MockProxy<Repository<VehicleLocationFlag>>;
  let mockInsertQueryBuilder: MockProxy<InsertQueryBuilder<VehicleLocationFlag>>;

  beforeEach(() => {
    mockFlagRepository = mock<Repository<VehicleLocationFlag>>();
    mockInsertQueryBuilder = mock<InsertQueryBuilder<VehicleLocationFlag>>();
    mockInsertQueryBuilder.values.mockReturnThis();
    mockInsertQueryBuilder.orIgnore.mockReturnThis();
    const mockQueryBuilder = mock<SelectQueryBuilder<VehicleLocationFlag>>();
    mockQueryBuilder.insert.mockReturnValue(mockInsertQueryBuilder);
    mockFlagRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);
    repository = new VehicleLocationFlagRepository(mockFlagRepository);
  });

  describe('The record() method', () => {
    beforeEach(async () => {
      await repository.record(fakeVin, { isPresent: true, place: QuietPlace.Home }, fakeObservedAt);
    });

    it('should create the flag when the vehicle has none for this place', () => {
      expect(mockInsertQueryBuilder.values).toHaveBeenCalledWith({
        is_present: true,
        observed_at: fakeObservedAt,
        place: QuietPlace.Home,
        vin: fakeVin,
      });
    });

    it('should leave an existing flag to the guarded update', () => {
      expect(mockInsertQueryBuilder.orIgnore).toHaveBeenCalledTimes(1);
    });

    it('should only replace a flag observed strictly before, so a late or replayed message never overwrites it', () => {
      expect(mockFlagRepository.update).toHaveBeenCalledWith(
        { observed_at: LessThan(fakeObservedAt), place: QuietPlace.Home, vin: fakeVin },
        { is_present: true, observed_at: fakeObservedAt }
      );
    });
  });

  describe('The findByVin() method', () => {
    let result: StoredPlaceFlag[];

    beforeEach(async () => {
      mockFlagRepository.find.mockResolvedValue([
        { is_present: null, observed_at: fakeObservedAt, place: QuietPlace.Work, vin: fakeVin } as VehicleLocationFlag,
      ]);

      result = await repository.findByVin(fakeVin);
    });

    it('should return the stored flags of the vehicle', () => {
      expect(result).toStrictEqual([{ isPresent: null, observedAt: fakeObservedAt, place: QuietPlace.Work }]);
    });
  });

  describe('The forget() method', () => {
    beforeEach(async () => {
      await repository.forget(fakeVin, [QuietPlace.Home, QuietPlace.Work]);
    });

    it('should mark the places as unknown and keep when they were last observed', () => {
      expect(mockFlagRepository.update).toHaveBeenCalledWith(
        { place: In([QuietPlace.Home, QuietPlace.Work]), vin: fakeVin },
        { is_present: null }
      );
    });
  });

  describe('The deleteByVin() method', () => {
    beforeEach(async () => {
      await repository.deleteByVin(fakeVin);
    });

    it('should delete every stored flag of the vehicle', () => {
      expect(mockFlagRepository.delete).toHaveBeenCalledWith({ vin: fakeVin });
    });
  });

  describe('The deleteObservedBefore() method', () => {
    let result: number;

    beforeEach(async () => {
      mockFlagRepository.delete.mockResolvedValue({ affected: 4, raw: [] });

      result = await repository.deleteObservedBefore(fakeObservedAt);
    });

    it('should delete the flags observed before the cutoff', () => {
      expect(mockFlagRepository.delete).toHaveBeenCalledWith({ observed_at: LessThan(fakeObservedAt) });
    });

    it('should return how many flags were deleted', () => {
      expect(result).toBe(4);
    });
  });
});
