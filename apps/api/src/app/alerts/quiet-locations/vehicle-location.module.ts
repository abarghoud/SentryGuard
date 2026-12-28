import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { VehicleLocationFlag } from '../../../entities/vehicle-location-flag.entity';
import { VehicleOwnerModule } from '../common/vehicle-owner.module';
import { vehicleLocationFlagRepositoryRequirementsSymbol } from '../interfaces/vehicle-location-flag-repository.requirements';
import { QuietLocationAlertFilter } from './quiet-location-alert-filter.service';
import { VehicleLocationFlagRepository } from './vehicle-location-flag.repository';
import { VehicleLocationTracker } from './vehicle-location-tracker.service';

@Module({
  exports: [QuietLocationAlertFilter, VehicleLocationTracker, vehicleLocationFlagRepositoryRequirementsSymbol],
  imports: [TypeOrmModule.forFeature([VehicleLocationFlag]), VehicleOwnerModule],
  providers: [
    QuietLocationAlertFilter,
    VehicleLocationTracker,
    { provide: vehicleLocationFlagRepositoryRequirementsSymbol, useClass: VehicleLocationFlagRepository },
  ],
})
export class VehicleLocationModule {}
