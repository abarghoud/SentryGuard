import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { Vehicle } from '../../../entities/vehicle.entity';
import { VehicleOwnerRepositoryRequirements } from '../interfaces/vehicle-owner-repository.requirements';
import { VehicleOwner } from '../interfaces/vehicle-owner.types';

@Injectable()
export class VehicleOwnerRepository implements VehicleOwnerRepositoryRequirements {
  constructor(
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>
  ) {}

  public async findOwnersByVin(vin: string): Promise<VehicleOwner[]> {
    const vehicles = await this.vehicleRepository.find({ select: { display_name: true, userId: true }, where: { vin } });
    return vehicles.map((vehicle) => ({ displayName: vehicle.display_name ?? undefined, userId: vehicle.userId }));
  }
}
