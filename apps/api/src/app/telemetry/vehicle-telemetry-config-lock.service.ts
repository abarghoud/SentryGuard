import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import pLimit from 'p-limit';
import { DataSource } from 'typeorm';

const LOCK_NAMESPACE = 256;
const LOCK_WAIT_TIMEOUT_MS = 15_000;
const MAX_CONCURRENT_CHANGES = 4;
const MAX_WAITING_CHANGES = 8;

@Injectable()
export class VehicleTelemetryConfigLock {
  private readonly changeSlots = pLimit(MAX_CONCURRENT_CHANGES);

  constructor(private readonly dataSource: DataSource) {}

  public async runExclusive<T>(vin: string, task: () => Promise<T>): Promise<T> {
    const changesInFlight = this.changeSlots.activeCount + this.changeSlots.pendingCount;
    const hasNoRoomLeft = changesInFlight >= MAX_CONCURRENT_CHANGES + MAX_WAITING_CHANGES;

    if (hasNoRoomLeft) {
      throw new ServiceUnavailableException('Too many telemetry configuration changes in progress, try again in a moment');
    }

    return await this.changeSlots(() => this.runHoldingLock(vin, task));
  }

  private async runHoldingLock<T>(vin: string, task: () => Promise<T>): Promise<T> {
    return await this.dataSource.transaction(async (entityManager) => {
      await entityManager.query(`SELECT set_config('lock_timeout', $1, true)`, [`${LOCK_WAIT_TIMEOUT_MS}ms`]);
      await entityManager.query(`SELECT pg_advisory_xact_lock($1, hashtext($2))`, [LOCK_NAMESPACE, vin]);

      return await task();
    });
  }
}
