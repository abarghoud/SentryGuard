import { Logger } from '@nestjs/common';
import { mock, MockProxy } from 'jest-mock-extended';

import { NotificationQueueService } from '../../notifications/notification-queue.service';
import { LateSentryBacklog } from './late-sentry-backlog.service';
import { LateSentrySummaryNotifier } from './late-sentry-summary-notifier.service';
import { LateSentrySummaryScheduler } from './late-sentry-summary-scheduler.service';
import { LateSentrySummary } from './late-sentry-summary.types';

describe('The LateSentrySummaryScheduler class', () => {
  const firstSummary: LateSentrySummary = {
    claimId: '6f1c2f8e-1b9e-4a55-9a0b-2f7c1d4e8a10',
    detectionCount: 112,
    firstDetectedAt: new Date('2026-12-03T03:08:15.000Z'),
    lastDetectedAt: new Date('2026-12-03T11:21:37.000Z'),
    vin: 'XP7YGCEKXSB596540',
  };
  const secondSummary: LateSentrySummary = {
    claimId: '6f1c2f8e-1b9e-4a55-9a0b-2f7c1d4e8a10',
    detectionCount: 3,
    firstDetectedAt: new Date('2026-12-03T10:00:00.000Z'),
    lastDetectedAt: new Date('2026-12-03T10:04:00.000Z'),
    vin: 'XP7YGCER6TB844202',
  };
  let lateSentryBacklog: MockProxy<LateSentryBacklog>;
  let lateSentrySummaryNotifier: MockProxy<LateSentrySummaryNotifier>;
  let notificationQueueService: MockProxy<NotificationQueueService>;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let scheduler: LateSentrySummaryScheduler;

  beforeEach(() => {
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    lateSentryBacklog = mock<LateSentryBacklog>();
    lateSentryBacklog.claimDueSummaries.mockResolvedValue([firstSummary, secondSummary]);
    lateSentrySummaryNotifier = mock<LateSentrySummaryNotifier>();
    lateSentrySummaryNotifier.notify.mockResolvedValue({ isNotified: true });
    notificationQueueService = mock<NotificationQueueService>();
    notificationQueueService.isAcceptingJobs.mockReturnValue(true);
    scheduler = new LateSentrySummaryScheduler(lateSentryBacklog, lateSentrySummaryNotifier, notificationQueueService);
  });

  afterEach(() => {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  describe('The sendDueSummaries() method', () => {
    describe('When the summaries are notified', () => {
      beforeEach(async () => {
        await scheduler.sendDueSummaries();
      });

      it('should send every summary claimed', () => {
        expect(lateSentrySummaryNotifier.notify.mock.calls).toStrictEqual([[firstSummary], [secondSummary]]);
      });

      it('should delete the detections of every summary sent', () => {
        expect(lateSentryBacklog.completeSummary.mock.calls).toStrictEqual([[firstSummary], [secondSummary]]);
      });
    });

    describe('When a summary could not be queued', () => {
      beforeEach(async () => {
        lateSentrySummaryNotifier.notify.mockResolvedValueOnce({ isNotified: false });

        await scheduler.sendDueSummaries();
      });

      it('should free its detections for the next run', () => {
        expect(lateSentryBacklog.releaseSummary).toHaveBeenCalledWith(firstSummary);
      });

      it('should not delete its detections', () => {
        expect(lateSentryBacklog.completeSummary).not.toHaveBeenCalledWith(firstSummary);
      });
    });

    describe('When a summary cannot be sent', () => {
      beforeEach(async () => {
        lateSentrySummaryNotifier.notify.mockRejectedValueOnce(new Error('connection terminated'));

        await scheduler.sendDueSummaries();
      });

      it('should keep its detections claimed until the claim expires', () => {
        expect(lateSentryBacklog.completeSummary).not.toHaveBeenCalledWith(firstSummary);
      });

      it('should still send the other summaries', () => {
        expect(lateSentrySummaryNotifier.notify).toHaveBeenCalledWith(secondSummary);
      });

      it('should log the vehicle whose summary is postponed', () => {
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('VIN XP7YGCEKXSB596540'));
      });
    });

    describe('When the notification queue is draining for shutdown', () => {
      beforeEach(async () => {
        notificationQueueService.isAcceptingJobs.mockReturnValue(false);

        await scheduler.sendDueSummaries();
      });

      it('should leave the late detections in the database for the next server', () => {
        expect(lateSentryBacklog.claimDueSummaries).not.toHaveBeenCalled();
      });
    });

    describe('When the due summaries cannot be claimed', () => {
      let act: () => Promise<void>;

      beforeEach(() => {
        lateSentryBacklog.claimDueSummaries.mockRejectedValue(new Error('connection terminated'));
        act = () => scheduler.sendDueSummaries();
      });

      it('should not let the error escape the timer', async () => {
        await expect(act()).resolves.toBeUndefined();
      });

      it('should log the error', async () => {
        await act();

        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[SENTRY_LATE_SUMMARY_ERROR]'));
      });
    });
  });
});
