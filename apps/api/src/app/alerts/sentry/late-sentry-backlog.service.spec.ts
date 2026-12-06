import { Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { mock, MockProxy } from 'jest-mock-extended';

import { LateSentryDetectionRepositoryRequirements } from '../interfaces/late-sentry-detection-repository.requirements';
import { SentryModeState, TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { LateSentryBacklog } from './late-sentry-backlog.service';
import { SentryAwarePaceTracker } from './sentry-aware-pace-tracker.service';
import { LateSentrySummary } from './late-sentry-summary.types';

describe('The LateSentryBacklog class', () => {
  const fakeVin = 'XP7YGCEKXSB596540';
  const now = new Date('2026-12-03T11:27:25.000Z');
  let repository: MockProxy<LateSentryDetectionRepositoryRequirements>;
  let paceTracker: MockProxy<SentryAwarePaceTracker>;
  let service: LateSentryBacklog;
  const claimedSummary: LateSentrySummary = {
    claimId: '6f1c2f8e-1b9e-4a55-9a0b-2f7c1d4e8a10',
    detectionCount: 112,
    firstDetectedAt: new Date('2026-12-03T03:08:15.000Z'),
    lastDetectedAt: new Date('2026-12-03T11:21:37.000Z'),
    vin: fakeVin,
  };

  const buildAwareMessage = (createdAt: string): TelemetryMessage =>
    plainToInstance(TelemetryMessage, {
      createdAt,
      data: [{ key: 'SentryMode', value: { sentryModeStateValue: SentryModeState.Aware } }],
      isResend: false,
      vin: fakeVin,
    });

  beforeEach(() => {
    jest.useFakeTimers({ now });
    repository = mock<LateSentryDetectionRepositoryRequirements>();
    paceTracker = mock<SentryAwarePaceTracker>();
    paceTracker.observe.mockReturnValue({ isArrivingAtLivePace: false });
    service = new LateSentryBacklog(repository, paceTracker);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('The deferIfLate() method', () => {
    describe('When the Aware was detected less than five minutes ago', () => {
      let result: { isDeferred: boolean };

      beforeEach(async () => {
        result = await service.deferIfLate(buildAwareMessage('2026-12-03T11:23:59.000Z'));
      });

      it('should let the alert go out at once', () => {
        expect(result).toStrictEqual({ isDeferred: false });
      });

      it('should not record it for a summary', () => {
        expect(repository.insert).not.toHaveBeenCalled();
      });

      it('should still track the pace of the vehicle Aware', () => {
        expect(paceTracker.observe).toHaveBeenCalledWith({ detectedAt: new Date('2026-12-03T11:23:59.000Z'), receivedAt: now, vin: fakeVin });
      });
    });

    describe('When the Aware is more than five minutes old but arrives at the vehicle live pace', () => {
      let result: { isDeferred: boolean };
      let logSpy: jest.SpyInstance;

      beforeEach(async () => {
        logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
        paceTracker.observe.mockReturnValue({ isArrivingAtLivePace: true });

        result = await service.deferIfLate(buildAwareMessage('2026-12-03T11:21:25.000Z'));
      });

      afterEach(() => {
        logSpy.mockRestore();
      });

      it('should let the alert go out at once, since the vehicle clock is behind', () => {
        expect(result).toStrictEqual({ isDeferred: false });
      });

      it('should not record it for a summary', () => {
        expect(repository.insert).not.toHaveBeenCalled();
      });

      it('should say the vehicle clock looks behind', () => {
        expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('[SENTRY_ALERT_LATE_LIVE]'));
      });
    });

    describe('When the Aware was detected exactly five minutes ago', () => {
      it('should let the alert go out at once', async () => {
        expect(await service.deferIfLate(buildAwareMessage('2026-12-03T11:22:25.000Z'))).toStrictEqual({ isDeferred: false });
      });
    });

    describe('When the Aware was detected more than five minutes ago', () => {
      let result: { isDeferred: boolean };

      beforeEach(async () => {
        result = await service.deferIfLate(buildAwareMessage('2026-12-03T03:08:15.000Z'));
      });

      it('should hold the alert back for the summary', () => {
        expect(result).toStrictEqual({ isDeferred: true });
      });

      it('should record when the vehicle detected it and when it reached us', () => {
        expect(repository.insert).toHaveBeenCalledWith({
          detectedAt: new Date('2026-12-03T03:08:15.000Z'),
          receivedAt: now,
          vin: fakeVin,
        });
      });
    });

    describe('When the late Aware cannot be recorded', () => {
      let result: { isDeferred: boolean };
      let warnSpy: jest.SpyInstance;

      beforeEach(async () => {
        warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        repository.insert.mockRejectedValue(new Error('connection terminated'));

        result = await service.deferIfLate(buildAwareMessage('2026-12-03T03:08:15.000Z'));
      });

      afterEach(() => {
        warnSpy.mockRestore();
      });

      it('should let the alert go out rather than lose it', () => {
        expect(result).toStrictEqual({ isDeferred: false });
      });

      it('should say why the alert was not held back', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[SENTRY_LATE_SUMMARY_ERROR]'));
      });
    });
  });

  describe('The assessLateness() method', () => {
    describe('When the Sentry event was detected less than five minutes ago', () => {
      it('should not call it late', () => {
        expect(service.assessLateness(buildAwareMessage('2026-12-03T11:23:59.000Z'))).toStrictEqual({ isLate: false });
      });
    });

    describe('When the Sentry event is more than five minutes old and arrives in a backlog', () => {
      it('should call it late', () => {
        expect(service.assessLateness(buildAwareMessage('2026-12-03T03:08:15.000Z'))).toStrictEqual({ isLate: true });
      });
    });

    describe('When the Sentry event is more than five minutes old but arrives at the vehicle live pace', () => {
      let logSpy: jest.SpyInstance;

      beforeEach(() => {
        logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
        paceTracker.observe.mockReturnValue({ isArrivingAtLivePace: true });
      });

      afterEach(() => {
        logSpy.mockRestore();
      });

      it('should not call it late, since the vehicle clock is behind', () => {
        expect(service.assessLateness(buildAwareMessage('2026-12-03T11:21:25.000Z'))).toStrictEqual({ isLate: false });
      });
    });
  });

  describe('The claimDueSummaries() method', () => {
    const quietDetection = { detectedAt: new Date('2026-12-03T03:08:15.000Z'), receivedAt: new Date('2026-12-03T11:26:25.000Z'), vin: fakeVin };
    const activeDetection = { detectedAt: new Date('2026-12-03T10:00:00.000Z'), receivedAt: new Date('2026-12-03T11:27:00.000Z'), vin: 'XP7YGCER6TB844202' };

    describe('When a vehicle has been quiet for a minute and another still sends', () => {
      let result: LateSentrySummary[];

      beforeEach(async () => {
        repository.findUnclaimed.mockResolvedValue([quietDetection, activeDetection]);
        repository.claim.mockResolvedValue([quietDetection]);

        result = await service.claimDueSummaries();
      });

      it('should look at the detections no server holds at this time', () => {
        expect(repository.findUnclaimed).toHaveBeenCalledWith(now);
      });

      it('should claim only the quiet vehicle, for five minutes', () => {
        expect(repository.claim).toHaveBeenCalledWith([fakeVin], {
          claimId: expect.stringMatching(/^[0-9a-f-]{36}$/),
          claimedUntil: new Date('2026-12-03T11:32:25.000Z'),
          now,
        });
      });

      it('should return one summary for the detections it obtained', () => {
        expect(result).toStrictEqual([
          {
            claimId: expect.stringMatching(/^[0-9a-f-]{36}$/),
            detectionCount: 1,
            firstDetectedAt: quietDetection.detectedAt,
            lastDetectedAt: quietDetection.detectedAt,
            vin: fakeVin,
          },
        ]);
      });
    });

    describe('When no vehicle is due', () => {
      let result: LateSentrySummary[];

      beforeEach(async () => {
        repository.findUnclaimed.mockResolvedValue([activeDetection]);

        result = await service.claimDueSummaries();
      });

      it('should claim nothing', () => {
        expect(repository.claim).not.toHaveBeenCalled();
      });

      it('should return no summary', () => {
        expect(result).toStrictEqual([]);
      });
    });

    describe('When another server claimed the vehicle first', () => {
      it('should return no summary', async () => {
        repository.findUnclaimed.mockResolvedValue([quietDetection]);
        repository.claim.mockResolvedValue([]);

        expect(await service.claimDueSummaries()).toStrictEqual([]);
      });
    });
  });

  describe('The completeSummary() method', () => {
    describe('When the summary has been sent', () => {
      it('should delete the detections it covers', async () => {
        await service.completeSummary(claimedSummary);

        expect(repository.deleteClaimed).toHaveBeenCalledWith(claimedSummary);
      });
    });
  });

  describe('The releaseSummary() method', () => {
    describe('When the summary could not be sent', () => {
      it('should free the detections it covers for the next run', async () => {
        await service.releaseSummary(claimedSummary);

        expect(repository.releaseClaim).toHaveBeenCalledWith(claimedSummary);
      });
    });
  });
});
