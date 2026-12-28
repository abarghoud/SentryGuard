import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LessThan, Repository } from 'typeorm';

import { AlertEvent } from '../../entities/alert-event.entity';
import type { VehicleLocationFlagRepositoryRequirements } from './interfaces/vehicle-location-flag-repository.requirements';
import { vehicleLocationFlagRepositoryRequirementsSymbol } from './interfaces/vehicle-location-flag-repository.requirements';

const DEFAULT_RETENTION_DAYS = 30;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class ScheduledDataRetentionService {
  private readonly logger = new Logger(ScheduledDataRetentionService.name);
  private readonly retentionDays = this.resolveRetentionDays();

  constructor(
    @InjectRepository(AlertEvent)
    private readonly alertEventRepository: Repository<AlertEvent>,
    @Inject(vehicleLocationFlagRepositoryRequirementsSymbol)
    private readonly vehicleLocationFlagRepository: VehicleLocationFlagRepositoryRequirements
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  public async purgeExpiredAlertEvents(): Promise<void> {
    const cutoff = new Date(Date.now() - this.retentionDays * MILLISECONDS_PER_DAY);
    const result = await this.alertEventRepository.delete({ created_at: LessThan(cutoff) });

    this.logger.log(`[RETENTION] Deleted ${result.affected ?? 0} alert event(s) older than ${this.retentionDays} days`);
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  public async purgeExpiredVehicleLocationFlags(): Promise<void> {
    const retentionMs = this.retentionDays * MILLISECONDS_PER_DAY;
    const cutoff = new Date(Date.now() - retentionMs);
    const deletedCount = await this.vehicleLocationFlagRepository.deleteObservedBefore(cutoff);

    this.logger.log(`[RETENTION] Deleted ${deletedCount} vehicle location flag(s) older than ${this.retentionDays} days`);
  }

  private resolveRetentionDays(): number {
    const configured = Number(process.env.ALERT_RETENTION_DAYS);

    return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_RETENTION_DAYS;
  }
}
