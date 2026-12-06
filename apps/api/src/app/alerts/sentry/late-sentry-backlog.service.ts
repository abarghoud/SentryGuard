import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';

import { CaughtError } from '../../../common/utils/caught-error';
import {
  SENTRY_ALERT_MAX_EVENT_AGE_MS,
  SENTRY_LATE_SUMMARY_CLAIM_LEASE_MS,
  SENTRY_LATE_SUMMARY_MAX_WAIT_MS,
  SENTRY_LATE_SUMMARY_SETTLE_MS,
} from '../../../config/late-sentry-summary.config';
import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import type { LateSentryDetectionRepositoryRequirements } from '../interfaces/late-sentry-detection-repository.requirements';
import { lateSentryDetectionRepositoryRequirementsSymbol } from '../interfaces/late-sentry-detection-repository.requirements';
import { LateSentryDetectionRecord, LateSentrySummary } from './late-sentry-summary.types';
import { findDueVins, summariseDetections } from './late-sentry-summary.util';
import { SentryAwarePaceTracker } from './sentry-aware-pace-tracker.service';

@Injectable()
export class LateSentryBacklog {
  private readonly logger = new Logger(LateSentryBacklog.name);

  constructor(
    @Inject(lateSentryDetectionRepositoryRequirementsSymbol)
    private readonly repository: LateSentryDetectionRepositoryRequirements,
    private readonly sentryAwarePaceTracker: SentryAwarePaceTracker
  ) {}

  public async deferIfLate(telemetryMessage: TelemetryMessage): Promise<{ isDeferred: boolean }> {
    const detection = this.toDetection(telemetryMessage);
    return this.assessDetection(detection).isLate ? await this.defer(detection) : { isDeferred: false };
  }

  public assessLateness(telemetryMessage: TelemetryMessage): { isLate: boolean } {
    return this.assessDetection(this.toDetection(telemetryMessage));
  }

  public async claimDueSummaries(): Promise<LateSentrySummary[]> {
    const now = new Date();
    const settledBefore = new Date(now.getTime() - SENTRY_LATE_SUMMARY_SETTLE_MS);
    const heldSince = new Date(now.getTime() - SENTRY_LATE_SUMMARY_MAX_WAIT_MS);
    const dueVins = findDueVins(await this.repository.findUnclaimed(now), settledBefore, heldSince);

    return dueVins.length === 0 ? [] : await this.claim(dueVins, now);
  }

  public async completeSummary(summary: LateSentrySummary): Promise<void> {
    await this.repository.deleteClaimed(summary);
  }

  public async releaseSummary(summary: LateSentrySummary): Promise<void> {
    await this.repository.releaseClaim(summary);
  }

  private async claim(vins: string[], now: Date): Promise<LateSentrySummary[]> {
    const claimId = randomUUID();
    const claimedUntil = new Date(now.getTime() + SENTRY_LATE_SUMMARY_CLAIM_LEASE_MS);

    return summariseDetections(await this.repository.claim(vins, { claimId, claimedUntil, now }), claimId);
  }

  private toDetection(telemetryMessage: TelemetryMessage): LateSentryDetectionRecord {
    return { detectedAt: new Date(telemetryMessage.createdAt), receivedAt: new Date(), vin: telemetryMessage.vin };
  }

  private assessDetection(detection: LateSentryDetectionRecord): { isLate: boolean } {
    const { isArrivingAtLivePace } = this.sentryAwarePaceTracker.observe(detection);

    if (detection.receivedAt.getTime() - detection.detectedAt.getTime() <= SENTRY_ALERT_MAX_EVENT_AGE_MS) {
      return { isLate: false };
    }

    return isArrivingAtLivePace ? this.treatAsLive(detection) : { isLate: true };
  }

  private treatAsLive({ detectedAt, vin }: LateSentryDetectionRecord): { isLate: boolean } {
    this.logger.log(`[SENTRY_ALERT_LATE_LIVE] VIN ${vin}: Sentry event dated ${detectedAt.toISOString()} arrives at the vehicle live pace, its clock looks behind: alerting at once`);
    return { isLate: false };
  }

  private async defer(detection: LateSentryDetectionRecord): Promise<{ isDeferred: boolean }> {
    try {
      await this.repository.insert(detection);
      this.logger.log(`[SENTRY_ALERT_LATE] VIN ${detection.vin}: Aware detected at ${detection.detectedAt.toISOString()} held back for the late summary`);
      return { isDeferred: true };
    } catch (error) {
      this.logger.warn(`[SENTRY_LATE_SUMMARY_ERROR] VIN ${detection.vin}: late Aware could not be held back, alerting at once: ${new CaughtError(error).describe()}`);
      return { isDeferred: false };
    }
  }
}
