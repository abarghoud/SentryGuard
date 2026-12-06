import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThanOrEqual, Or, Repository } from 'typeorm';

import { LateSentryDetection } from '../../../entities/late-sentry-detection.entity';
import { LateSentryDetectionRepositoryRequirements } from '../interfaces/late-sentry-detection-repository.requirements';
import { LateSentryClaim, LateSentryDetectionRecord, LateSentrySummary } from './late-sentry-summary.types';

@Injectable()
export class LateSentryDetectionRepository implements LateSentryDetectionRepositoryRequirements {
  constructor(
    @InjectRepository(LateSentryDetection)
    private readonly detectionRepository: Repository<LateSentryDetection>
  ) {}

  public async insert(detection: LateSentryDetectionRecord): Promise<void> {
    await this.detectionRepository
      .createQueryBuilder()
      .insert()
      .values({ detected_at: detection.detectedAt, received_at: detection.receivedAt, vin: detection.vin })
      .orIgnore()
      .execute();
  }

  public async findUnclaimed(now: Date): Promise<LateSentryDetectionRecord[]> {
    const detections = await this.detectionRepository.find({ where: { claimed_until: Or(IsNull(), LessThanOrEqual(now)) } });
    return detections.map((detection) => this.toRecord(detection));
  }

  public async claim(vins: string[], claim: LateSentryClaim): Promise<LateSentryDetectionRecord[]> {
    await this.detectionRepository.update(
      { claimed_until: Or(IsNull(), LessThanOrEqual(claim.now)), vin: In(vins) },
      { claim_id: claim.claimId, claimed_until: claim.claimedUntil }
    );
    const claimedDetections = await this.detectionRepository.find({ where: { claim_id: claim.claimId } });

    return claimedDetections.map((detection) => this.toRecord(detection));
  }

  public async deleteClaimed(summary: LateSentrySummary): Promise<void> {
    await this.detectionRepository.delete({ claim_id: summary.claimId, vin: summary.vin });
  }

  public async releaseClaim(summary: LateSentrySummary): Promise<void> {
    await this.detectionRepository.update({ claim_id: summary.claimId, vin: summary.vin }, { claim_id: null, claimed_until: null });
  }

  private toRecord(detection: LateSentryDetection): LateSentryDetectionRecord {
    return { detectedAt: detection.detected_at, receivedAt: detection.received_at, vin: detection.vin };
  }
}
