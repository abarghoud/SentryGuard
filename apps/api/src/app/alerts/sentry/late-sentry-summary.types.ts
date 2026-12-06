export interface LateSentryClaim {
  claimId: string;
  claimedUntil: Date;
  now: Date;
}

export interface LateSentryDetectionRecord {
  detectedAt: Date;
  receivedAt: Date;
  vin: string;
}

export interface LateSentrySummary {
  claimId: string;
  detectionCount: number;
  firstDetectedAt: Date;
  lastDetectedAt: Date;
  vin: string;
}
