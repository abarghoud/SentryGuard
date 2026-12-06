import { mock, MockProxy } from 'jest-mock-extended';
import { In, IsNull, LessThanOrEqual, Or, Repository } from 'typeorm';

import { LateSentryDetection } from '../../../entities/late-sentry-detection.entity';
import { LateSentryDetectionRepository } from './late-sentry-detection.repository';
import { LateSentryDetectionRecord, LateSentrySummary } from './late-sentry-summary.types';

describe('The LateSentryDetectionRepository class', () => {
  const fakeVin = 'XP7YGCEKXSB596540';
  let detectionRepository: MockProxy<Repository<LateSentryDetection>>;
  let repository: LateSentryDetectionRepository;
  const claimedSummary: LateSentrySummary = {
    claimId: '6f1c2f8e-1b9e-4a55-9a0b-2f7c1d4e8a10',
    detectionCount: 112,
    firstDetectedAt: new Date('2026-12-03T03:08:15.000Z'),
    lastDetectedAt: new Date('2026-12-03T11:21:37.000Z'),
    vin: fakeVin,
  };

  beforeEach(() => {
    detectionRepository = mock<Repository<LateSentryDetection>>();
    repository = new LateSentryDetectionRepository(detectionRepository);
  });

  describe('The insert() method', () => {
    describe('When a late Aware is recorded', () => {
      const queryBuilder = { execute: jest.fn(), insert: jest.fn(), orIgnore: jest.fn(), values: jest.fn() };

      beforeEach(async () => {
        Object.values(queryBuilder).forEach((step) => step.mockReturnValue(queryBuilder));
        detectionRepository.createQueryBuilder.mockReturnValue(queryBuilder as never);

        await repository.insert({
          detectedAt: new Date('2026-12-03T03:08:15.000Z'),
          receivedAt: new Date('2026-12-03T11:27:25.000Z'),
          vin: fakeVin,
        });
      });

      it('should store the vehicle, the detection time and the reception time', () => {
        expect(queryBuilder.values).toHaveBeenCalledWith({
          detected_at: new Date('2026-12-03T03:08:15.000Z'),
          received_at: new Date('2026-12-03T11:27:25.000Z'),
          vin: fakeVin,
        });
      });

      it('should ignore a detection already stored, so a replayed message counts once', () => {
        expect(queryBuilder.orIgnore).toHaveBeenCalled();
      });
    });
  });

  describe('The findUnclaimed() method', () => {
    const now = new Date('2026-12-03T11:27:25.000Z');

    describe('When detections wait for their summary', () => {
      let result: LateSentryDetectionRecord[];

      beforeEach(async () => {
        detectionRepository.find.mockResolvedValue([
          { claim_id: null, claimed_until: null, detected_at: new Date('2026-12-03T03:08:15.000Z'), received_at: new Date('2026-12-03T11:25:00.000Z'), vin: fakeVin },
        ]);

        result = await repository.findUnclaimed(now);
      });

      it('should read the detections never claimed or whose claim expired', () => {
        expect(detectionRepository.find).toHaveBeenCalledWith({ where: { claimed_until: Or(IsNull(), LessThanOrEqual(now)) } });
      });

      it('should return them with their detection and reception times', () => {
        expect(result).toStrictEqual([{ detectedAt: new Date('2026-12-03T03:08:15.000Z'), receivedAt: new Date('2026-12-03T11:25:00.000Z'), vin: fakeVin }]);
      });
    });
  });

  describe('The claim() method', () => {
    const claim = {
      claimId: '6f1c2f8e-1b9e-4a55-9a0b-2f7c1d4e8a10',
      claimedUntil: new Date('2026-12-03T11:32:25.000Z'),
      now: new Date('2026-12-03T11:27:25.000Z'),
    };

    describe('When the detections of a vehicle are claimed', () => {
      let result: LateSentryDetectionRecord[];

      beforeEach(async () => {
        detectionRepository.find.mockResolvedValue([
          { claim_id: claim.claimId, claimed_until: claim.claimedUntil, detected_at: new Date('2026-12-03T03:08:15.000Z'), received_at: new Date('2026-12-03T11:25:00.000Z'), vin: fakeVin },
        ]);

        result = await repository.claim([fakeVin], claim);
      });

      it('should mark only the detections no other server holds, so a summary is sent once', () => {
        expect(detectionRepository.update).toHaveBeenCalledWith(
          { claimed_until: Or(IsNull(), LessThanOrEqual(claim.now)), vin: In([fakeVin]) },
          { claim_id: claim.claimId, claimed_until: claim.claimedUntil }
        );
      });

      it('should read back the detections this claim obtained', () => {
        expect(detectionRepository.find).toHaveBeenCalledWith({ where: { claim_id: claim.claimId } });
      });

      it('should return the detections claimed', () => {
        expect(result).toStrictEqual([{ detectedAt: new Date('2026-12-03T03:08:15.000Z'), receivedAt: new Date('2026-12-03T11:25:00.000Z'), vin: fakeVin }]);
      });
    });
  });

  describe('The deleteClaimed() method', () => {
    describe('When the summary of a claim has been sent', () => {
      beforeEach(async () => {
        await repository.deleteClaimed(claimedSummary);
      });

      it('should delete only the detections of that claim', () => {
        expect(detectionRepository.delete).toHaveBeenCalledWith({ claim_id: claimedSummary.claimId, vin: fakeVin });
      });
    });
  });

  describe('The releaseClaim() method', () => {
    describe('When the summary of a claim could not be sent', () => {
      beforeEach(async () => {
        await repository.releaseClaim(claimedSummary);
      });

      it('should free the detections of that claim for the next run', () => {
        expect(detectionRepository.update).toHaveBeenCalledWith({ claim_id: claimedSummary.claimId, vin: fakeVin }, { claim_id: null, claimed_until: null });
      });
    });
  });
});
