import { mock, MockProxy } from 'jest-mock-extended';
import { DataSource, EntityManager } from 'typeorm';

import { VehicleTelemetryConfigLock } from './vehicle-telemetry-config-lock.service';

describe('The VehicleTelemetryConfigLock class', () => {
  const fakeVin = 'TESTVEH0000000001';

  let lock: VehicleTelemetryConfigLock;
  let mockEntityManager: MockProxy<EntityManager>;
  let executionOrder: string[];

  beforeEach(() => {
    executionOrder = [];
    mockEntityManager = mock<EntityManager>();
    mockEntityManager.query.mockImplementation(async (query: string) => {
      executionOrder.push(query);
    });
    const mockDataSource = mock<DataSource>();
    const runInTransaction = async (run: (entityManager: EntityManager) => Promise<unknown>): Promise<unknown> => run(mockEntityManager);
    (mockDataSource.transaction as jest.Mock).mockImplementation(runInTransaction);
    lock = new VehicleTelemetryConfigLock(mockDataSource);
  });

  describe('The runExclusive() method', () => {
    describe('When the task succeeds', () => {
      let result: string;

      beforeEach(async () => {
        const task = async (): Promise<string> => {
          executionOrder.push('task');

          return 'done';
        };

        result = await lock.runExclusive(fakeVin, task);
      });

      it('should return what the task returns', () => {
        expect(result).toBe('done');
      });

      it('should bound the wait for the lock to 15 seconds', () => {
        expect(mockEntityManager.query).toHaveBeenCalledWith(`SELECT set_config('lock_timeout', $1, true)`, ['15000ms']);
      });

      it('should take a lock of this vehicle that ends with the transaction', () => {
        expect(mockEntityManager.query).toHaveBeenCalledWith(`SELECT pg_advisory_xact_lock($1, hashtext($2))`, [256, fakeVin]);
      });

      it('should only run the task once the lock is held', () => {
        expect(executionOrder).toStrictEqual([
          `SELECT set_config('lock_timeout', $1, true)`,
          `SELECT pg_advisory_xact_lock($1, hashtext($2))`,
          'task',
        ]);
      });
    });

    describe('When the lock cannot be taken in time', () => {
      const expectedError = 'canceling statement due to lock timeout';
      let task: jest.Mock;
      let act: () => Promise<unknown>;

      beforeEach(() => {
        task = jest.fn();
        mockEntityManager.query.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error(expectedError));
        act = () => lock.runExclusive(fakeVin, task);
      });

      it('should fail', async () => {
        await expect(act()).rejects.toThrow(expectedError);
      });

      it('should not run the task', async () => {
        await act().catch(() => undefined);

        expect(task).not.toHaveBeenCalled();
      });
    });
  });
});
