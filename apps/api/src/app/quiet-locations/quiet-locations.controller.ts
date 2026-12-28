import { Body, Controller, Logger, Param, Patch, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { ConsentGuard } from '../../common/guards/consent.guard';
import { ThrottleOptions } from '../../config/throttle.config';
import { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UpdateQuietLocationsResult } from './quiet-locations.types';
import { UpdateQuietLocationsDto } from './update-quiet-locations.dto';
import { VehicleQuietLocationsConfigService } from './vehicle-quiet-locations-config.service';

@Controller('vehicles')
@UseGuards(JwtAuthGuard, ConsentGuard)
export class QuietLocationsController {
  private readonly logger = new Logger(QuietLocationsController.name);

  constructor(private readonly vehicleQuietLocationsConfigService: VehicleQuietLocationsConfigService) {}

  @Throttle(ThrottleOptions.authenticatedWrite())
  @Patch(':vin/quiet-locations')
  public async updateQuietLocations(
    @Param('vin') vin: string,
    @CurrentUser() user: User,
    @Body() body: UpdateQuietLocationsDto
  ): Promise<UpdateQuietLocationsResult> {
    this.logger.log(`Updating quiet locations for VIN: ${vin} (user: ${user.userId})`);

    return await this.vehicleQuietLocationsConfigService.updateQuietLocations(user.userId, vin, body);
  }
}
