import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

const LOCK_NAMESPACE = 256;
const LOCK_WAIT_TIMEOUT_MS = 15_000;

@Injectable()
export class VehicleTelemetryConfigLock {
  constructor(private readonly dataSource: DataSource) {}

  public async runExclusive<T>(vin: string, task: () => Promise<T>): Promise<T> {
    return await this.dataSource.transaction(async (entityManager) => {
      await entityManager.query(`SELECT set_config('lock_timeout', $1, true)`, [`${LOCK_WAIT_TIMEOUT_MS}ms`]);
      await entityManager.query(`SELECT pg_advisory_xact_lock($1, hashtext($2))`, [LOCK_NAMESPACE, vin]);

      return await task();
    });
  }
}
