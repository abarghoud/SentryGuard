import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Vehicle } from '../../../entities/vehicle.entity';
import { vehicleOwnerRepositoryRequirementsSymbol } from '../interfaces/vehicle-owner-repository.requirements';
import { VehicleOwnerRepository } from './vehicle-owner.repository';

@Module({
  exports: [vehicleOwnerRepositoryRequirementsSymbol],
  imports: [TypeOrmModule.forFeature([Vehicle])],
  providers: [{ provide: vehicleOwnerRepositoryRequirementsSymbol, useClass: VehicleOwnerRepository }],
})
export class VehicleOwnerModule {}
