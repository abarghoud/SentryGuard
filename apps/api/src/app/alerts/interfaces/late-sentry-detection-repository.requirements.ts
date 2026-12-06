import { LateSentryClaim, LateSentryDetectionRecord, LateSentrySummary } from '../sentry/late-sentry-summary.types';

export const lateSentryDetectionRepositoryRequirementsSymbol = Symbol('LateSentryDetectionRepositoryRequirements');

export interface LateSentryDetectionRepositoryRequirements {
  claim(vins: string[], claim: LateSentryClaim): Promise<LateSentryDetectionRecord[]>;
  deleteClaimed(summary: LateSentrySummary): Promise<void>;
  findUnclaimed(now: Date): Promise<LateSentryDetectionRecord[]>;
  insert(detection: LateSentryDetectionRecord): Promise<void>;
  releaseClaim(summary: LateSentrySummary): Promise<void>;
}
