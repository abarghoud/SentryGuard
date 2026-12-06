import { mock, MockProxy } from 'jest-mock-extended';
import { Repository } from 'typeorm';

import { Vehicle } from '../../../entities/vehicle.entity';
import { VehicleOwner } from '../interfaces/vehicle-owner.types';
import { VehicleOwnerRepository } from './vehicle-owner.repository';

describe('The VehicleOwnerRepository class', () => {
  const fakeVin = 'XP7YGCEKXSB596540';
  let vehicleRepository: MockProxy<Repository<Vehicle>>;
  let repository: VehicleOwnerRepository;

  beforeEach(() => {
    vehicleRepository = mock<Repository<Vehicle>>();
    repository = new VehicleOwnerRepository(vehicleRepository);
  });

  describe('The findOwnersByVin() method', () => {
    describe('When two users share the vehicle', () => {
      let result: VehicleOwner[];

      beforeEach(async () => {
        vehicleRepository.find.mockResolvedValue([
          { display_name: 'My Tesla', userId: 'user-1' } as Vehicle,
          { userId: 'user-2' } as Vehicle,
        ]);

        result = await repository.findOwnersByVin(fakeVin);
      });

      it('should only read the owner and the vehicle name of that VIN', () => {
        expect(vehicleRepository.find).toHaveBeenCalledWith({ select: { display_name: true, userId: true }, where: { vin: fakeVin } });
      });

      it('should return each owner with the name they gave the vehicle', () => {
        expect(result).toStrictEqual([
          { displayName: 'My Tesla', userId: 'user-1' },
          { displayName: undefined, userId: 'user-2' },
        ]);
      });
    });
  });
});
