import { Logger } from '@nestjs/common';
import { mock, MockProxy } from 'jest-mock-extended';
import { NotificationLane } from './notification-lane.enum';
import { NotificationQueueService } from './notification-queue.service';
import { TokenBucketRateLimiterService } from '../../common/services/token-bucket-rate-limiter.service';
import { AlertChannelDeliveryError } from '../alerts/common/alert-channel-delivery.error';
import { NotificationChannel } from '../alerts/enums/notification-channel.enum';

describe('The NotificationQueueService class', () => {
  let mockRateLimiter: MockProxy<TokenBucketRateLimiterService>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockRateLimiter = mock<TokenBucketRateLimiterService>();
    mockRateLimiter.acquire.mockResolvedValue(undefined);
  });

  describe('The enqueue() method', () => {
    it('should execute the enqueued task', async () => {
      const service = new NotificationQueueService(mockRateLimiter, 100, 2);
      const task = jest.fn().mockResolvedValue(undefined);

      service.enqueue(task, { label: 'TEST:user-1', vin: 'VIN-1', correlationId: 'corr-1' });

      await service.drain(1000);

      expect(task).toHaveBeenCalledTimes(1);
      expect(mockRateLimiter.acquire).toHaveBeenCalledTimes(1);
    });

    it('should acquire a rate limiter token before executing each task', async () => {
      const service = new NotificationQueueService(mockRateLimiter, 100, 2);
      const firstTask = jest.fn().mockResolvedValue(undefined);
      const secondTask = jest.fn().mockResolvedValue(undefined);

      service.enqueue(firstTask, { label: 'A', vin: 'VIN-1' });
      service.enqueue(secondTask, { label: 'B', vin: 'VIN-2' });

      await service.drain(1000);

      expect(mockRateLimiter.acquire).toHaveBeenCalledTimes(2);
    });

    it('should keep processing remaining tasks when a task fails', async () => {
      const service = new NotificationQueueService(mockRateLimiter, 100, 2);
      const failingTask = jest.fn().mockRejectedValue(new Error('Network Error'));
      const healthyTask = jest.fn().mockResolvedValue(undefined);

      service.enqueue(failingTask, { label: 'FAILING', vin: 'VIN-1' });
      service.enqueue(healthyTask, { label: 'HEALTHY', vin: 'VIN-2' });

      await service.drain(1000);

      expect(failingTask).toHaveBeenCalledTimes(1);
      expect(healthyTask).toHaveBeenCalledTimes(1);
    });

    it('should drop new tasks when the queue is full', async () => {
      const service = new NotificationQueueService(mockRateLimiter, 1, 1);
      const blockingTask = jest.fn().mockReturnValue(new Promise<void>(() => undefined));
      const droppedTask = jest.fn().mockResolvedValue(undefined);

      service.enqueue(blockingTask, { label: 'BLOCKING', vin: 'VIN-1' });
      service.enqueue(droppedTask, { label: 'DROPPED', vin: 'VIN-2' });

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(droppedTask).not.toHaveBeenCalled();
      expect(blockingTask).toHaveBeenCalledTimes(1);
    });

    it('should drop new tasks once drain has started', async () => {
      const service = new NotificationQueueService(mockRateLimiter, 100, 1);
      const droppedTask = jest.fn().mockResolvedValue(undefined);

      await service.drain(10);
      service.enqueue(droppedTask, { label: 'DROPPED', vin: 'VIN-1' });

      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(droppedTask).not.toHaveBeenCalled();
    });
  });

  describe('When retries fill their lane', () => {
    let service: NotificationQueueService;
    let freshAlertTask: jest.Mock;

    beforeEach(async () => {
      service = new NotificationQueueService(mockRateLimiter, 100, 1);
      freshAlertTask = jest.fn().mockResolvedValue(undefined);
      const hangingRetry = jest.fn().mockReturnValue(new Promise<void>(() => undefined));

      service.enqueue(hangingRetry, { label: 'RETRY-1', lane: NotificationLane.Retry, vin: 'VIN-1' });
      service.enqueue(hangingRetry, { label: 'RETRY-2', lane: NotificationLane.Retry, vin: 'VIN-2' });
      service.enqueue(freshAlertTask, { label: 'FRESH', vin: 'VIN-3' });

      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    it('should still run a fresh alert right away', () => {
      expect(freshAlertTask).toHaveBeenCalledTimes(1);
    });

    it('should leave the retry backlog minus the retries that are running or waiting', () => {
      expect(service.countFreeRetrySlots(20)).toBe(18);
    });

    it('should leave no slot once the retry backlog is reached', () => {
      expect(service.countFreeRetrySlots(2)).toBe(0);
    });

    it('should stop waiting for the retry lane after the timeout', async () => {
      const startedAt = Date.now();

      await service.waitForRetryLaneIdle(60);

      expect(Date.now() - startedAt).toBeGreaterThanOrEqual(55);
    });
  });

  describe('The countFreeRetrySlots() method', () => {
    describe('When the whole queue is almost full', () => {
      it('should not offer more slots than the queue can take', () => {
        const service = new NotificationQueueService(mockRateLimiter, 3, 1);
        const hangingTask = jest.fn().mockReturnValue(new Promise<void>(() => undefined));
        service.enqueue(hangingTask, { label: 'FRESH-1', vin: 'VIN-1' });
        service.enqueue(hangingTask, { label: 'FRESH-2', vin: 'VIN-2' });

        expect(service.countFreeRetrySlots(20)).toBe(1);
      });
    });

    describe('When the queue is shutting down', () => {
      it('should offer no slot', async () => {
        const service = new NotificationQueueService(mockRateLimiter, 100, 1);
        await service.drain(10);

        expect(service.countFreeRetrySlots(20)).toBe(0);
      });
    });
  });

  describe('The waitForRetryLaneIdle() method', () => {
    describe('When the retries finish before the timeout', () => {
      it('should resolve once the retry lane is empty', async () => {
        const service = new NotificationQueueService(mockRateLimiter, 100, 1);
        const retry = jest.fn().mockImplementation(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
        service.enqueue(retry, { label: 'RETRY', lane: NotificationLane.Retry, vin: 'VIN-1' });

        await service.waitForRetryLaneIdle(5_000);

        expect(service.countFreeRetrySlots(20)).toBe(20);
      });
    });
  });

  describe('The isAcceptingJobs() method', () => {
    describe('When the queue is running', () => {
      it('should accept new jobs', () => {
        expect(new NotificationQueueService(mockRateLimiter, 100, 2).isAcceptingJobs()).toBe(true);
      });
    });

    describe('When the queue is draining for shutdown', () => {
      it('should refuse new jobs', async () => {
        const service = new NotificationQueueService(mockRateLimiter, 100, 2);

        await service.drain(0);

        expect(service.isAcceptingJobs()).toBe(false);
      });
    });
  });

  describe('The hasRoomFor() method', () => {
    describe('When the queue can take every job asked for', () => {
      it('should say there is room', () => {
        expect(new NotificationQueueService(mockRateLimiter, 2, 1).hasRoomFor(2)).toBe(true);
      });
    });

    describe('When the queue cannot take every job asked for', () => {
      it('should say there is no room', () => {
        const service = new NotificationQueueService(mockRateLimiter, 2, 1);
        service.enqueue(() => new Promise<void>(() => undefined), { label: 'SLOW', vin: 'VIN-1' });

        expect(service.hasRoomFor(2)).toBe(false);
      });
    });

    describe('When the queue is draining for shutdown', () => {
      it('should say there is no room', async () => {
        const service = new NotificationQueueService(mockRateLimiter, 100, 2);

        await service.drain(0);

        expect(service.hasRoomFor(1)).toBe(false);
      });
    });
  });

  describe('The has() method', () => {
    it('should return false for an unknown alert event id', () => {
      const service = new NotificationQueueService(mockRateLimiter, 100, 2);

      expect(service.has('unknown-id')).toBe(false);
    });

    it('should return true while a job carrying the alert event id is queued or running', async () => {
      const service = new NotificationQueueService(mockRateLimiter, 100, 1);
      const slowTask = jest.fn().mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });

      service.enqueue(slowTask, { label: 'SLOW', vin: 'VIN-1', alertEventId: 'alert-1' });

      expect(service.has('alert-1')).toBe(true);

      await service.drain(1000);

      expect(service.has('alert-1')).toBe(false);
    });

    it('should keep tracking an id referenced by multiple queued jobs', async () => {
      const service = new NotificationQueueService(mockRateLimiter, 100, 1);
      const task = jest.fn().mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });

      service.enqueue(task, { label: 'A', vin: 'VIN-1', alertEventId: 'alert-1' });
      service.enqueue(task, { label: 'B', vin: 'VIN-1', alertEventId: 'alert-1' });

      await service.drain(1000);

      expect(service.has('alert-1')).toBe(false);
      expect(task).toHaveBeenCalledTimes(2);
    });
  });

  describe('The drain() method', () => {
    it('should resolve when all tasks have completed', async () => {
      const service = new NotificationQueueService(mockRateLimiter, 100, 2);
      const slowTask = jest.fn().mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });

      service.enqueue(slowTask, { label: 'SLOW', vin: 'VIN-1' });

      await service.drain(5000);

      expect(slowTask).toHaveBeenCalledTimes(1);
    });

    it('should return after the timeout when tasks are still running', async () => {
      const service = new NotificationQueueService(mockRateLimiter, 100, 1);
      const blockingTask = jest.fn().mockReturnValue(new Promise<void>(() => undefined));

      service.enqueue(blockingTask, { label: 'BLOCKING', vin: 'VIN-1' });

      const start = Date.now();
      await service.drain(100);

      expect(Date.now() - start).toBeLessThan(2000);
    });
  });

  describe('The log level of a failed job', () => {
    let service: NotificationQueueService;
    let errorSpy: jest.SpyInstance;
    let warnSpy: jest.SpyInstance;

    const runFailingJob = async (error: unknown): Promise<void> => {
      service.enqueue(jest.fn().mockRejectedValue(error), { label: 'sentry:user-1', vin: 'VIN-1' });
      await service.drain(1000);
    };

    beforeEach(() => {
      service = new NotificationQueueService(mockRateLimiter, 100, 2);
      errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    describe('When a channel failed but another one delivered the alert', () => {
      beforeEach(async () => {
        await runFailingJob(new AlertChannelDeliveryError('Alert delivery failed on telegram', [NotificationChannel.Expo]));
      });

      it('should log the job failure as a warning', () => {
        expect(warnSpy).toHaveBeenCalledWith('[NOTIFICATION_QUEUE] Failed to execute notification sentry:user-1 for VIN VIN-1: Alert delivery failed on telegram');
      });

      it('should not log the job failure as an error', () => {
        expect(errorSpy).not.toHaveBeenCalled();
      });
    });

    describe('When no channel delivered the alert', () => {
      beforeEach(async () => {
        await runFailingJob(new AlertChannelDeliveryError('Alert delivery failed on expo,telegram', []));
      });

      it('should log the job failure as an error', () => {
        expect(errorSpy).toHaveBeenCalledWith('[NOTIFICATION_QUEUE] Failed to execute notification sentry:user-1 for VIN VIN-1: Alert delivery failed on expo,telegram');
      });
    });

    describe('When the job fails for another reason', () => {
      beforeEach(async () => {
        await runFailingJob(new Error('Database connection failed'));
      });

      it('should log the job failure as an error', () => {
        expect(errorSpy).toHaveBeenCalledWith('[NOTIFICATION_QUEUE] Failed to execute notification sentry:user-1 for VIN VIN-1: Database connection failed');
      });
    });
  });
});
