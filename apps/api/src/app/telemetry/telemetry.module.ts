import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TelemetryConfigController } from './telemetry-config.controller';
import { BreakInMonitoringController } from './break-in-monitoring.controller';
import { TelemetryConfigService } from './telemetry-config.service';
import { SentryModeConfigService } from './sentry-mode-config.service';
import { BreakInMonitoringConfigService } from './break-in-monitoring-config.service';
import { TeslaVehicleCommandService } from './services/tesla-vehicle-command.service';
import { Vehicle } from '../../entities/vehicle.entity';
import { User } from '../../entities/user.entity';
import { AuthModule } from '../auth/auth.module';
import { ConsentModule } from '../consent/consent.module';
import { VehicleLocationModule } from '../alerts/quiet-locations/vehicle-location.module';
import { LocationFieldsTelemetryPatcher } from './location-fields-telemetry-patcher.service';
import { VehicleTelemetryConfigLock } from './vehicle-telemetry-config-lock.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Vehicle, User]),
    AuthModule,
    ConsentModule,
    VehicleLocationModule,
  ],
  controllers: [TelemetryConfigController, BreakInMonitoringController],
  providers: [
    TelemetryConfigService,
    SentryModeConfigService,
    BreakInMonitoringConfigService,
    TeslaVehicleCommandService,
    LocationFieldsTelemetryPatcher,
    VehicleTelemetryConfigLock,
  ],
  exports: [TelemetryConfigService, SentryModeConfigService, BreakInMonitoringConfigService, TeslaVehicleCommandService, LocationFieldsTelemetryPatcher],
})
export class TelemetryModule {}