import { ServiceUnavailableException } from '@nestjs/common';
import { mock, MockProxy } from 'jest-mock-extended';
import { DataSource, EntityManager } from 'typeorm';

import { VehicleTelemetryConfigLock } from './vehicle-telemetry-config-lock.service';

describe('The VehicleTelemetryConfigLock class', () => {
  const fakeVin = 'TESTVEH0000000001';

  let lock: VehicleTelemetryConfigLock;
  let mockDataSource: MockProxy<DataSource>;
  let mockEntityManager: MockProxy<EntityManager>;
  let executionOrder: string[];

  beforeEach(() => {
    executionOrder = [];
    mockEntityManager = mock<EntityManager>();
    mockEntityManager.query.mockImplementation(async (query: string) => {
      executionOrder.push(query);
    });
    mockDataSource = mock<DataSource>();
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

    describe('When as many changes as one instance allows are already running', () => {
      const allowedConcurrentChanges = 4;
      let finishRunningChange: () => void;
      let waitingTask: jest.Mock;
      let waitingChange: Promise<unknown>;

      beforeEach(async () => {
        const runningTask = (): Promise<void> => new Promise((resolve) => (finishRunningChange = resolve));

        for (let started = 0; started < allowedConcurrentChanges; started++) {
          void lock.runExclusive(fakeVin, runningTask);
        }

        waitingTask = jest.fn().mockResolvedValue('done');
        waitingChange = lock.runExclusive(fakeVin, waitingTask);
        await new Promise(setImmediate);
      });

      it('should make the next change wait without opening a transaction, so it holds no database connection', () => {
        expect(mockDataSource.transaction).toHaveBeenCalledTimes(allowedConcurrentChanges);
      });

      it('should run the waiting change once a running one finishes', async () => {
        finishRunningChange();
        await waitingChange;

        expect(waitingTask).toHaveBeenCalled();
      });
    });

    describe('When the running and waiting changes leave no room', () => {
      const changesInFlight = 12;
      let rejectedTask: jest.Mock;
      let act: () => Promise<unknown>;

      beforeEach(() => {
        const neverEndingTask = (): Promise<void> => new Promise(() => undefined);

        for (let started = 0; started < changesInFlight; started++) {
          void lock.runExclusive(fakeVin, neverEndingTask);
        }

        rejectedTask = jest.fn();
        act = () => lock.runExclusive(fakeVin, rejectedTask);
      });

      it('should refuse the change as temporarily unavailable', async () => {
        await expect(act()).rejects.toThrow(ServiceUnavailableException);
      });

      it('should not run the task', async () => {
        await act().catch(() => undefined);

        expect(rejectedTask).not.toHaveBeenCalled();
      });
    });
  });
});
