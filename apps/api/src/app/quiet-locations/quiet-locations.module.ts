import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Vehicle } from '../../entities/vehicle.entity';
import { AuthModule } from '../auth/auth.module';
import { ConsentModule } from '../consent/consent.module';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { UserModule } from '../user/user.module';
import { QuietLocationsController } from './quiet-locations.controller';
import { VehicleQuietLocationsConfigService } from './vehicle-quiet-locations-config.service';

@Module({
  controllers: [QuietLocationsController],
  imports: [TypeOrmModule.forFeature([Vehicle]), AuthModule, ConsentModule, TelemetryModule, UserModule],
  providers: [VehicleQuietLocationsConfigService],
})
export class QuietLocationsModule {}
