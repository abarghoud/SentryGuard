import { Injectable } from '@nestjs/common';

import { LateSentryDetectionRecord } from './late-sentry-summary.types';

const LIVE_PACE_MIN_RATIO = 0.5;
const LIVE_PACE_MAX_LAG_CHANGE_MS = 30_000;

interface AwareSighting {
  detectedAt: number;
  receivedAt: number;
}

@Injectable()
export class SentryAwarePaceTracker {
  private readonly lastSightingByVin = new Map<string, AwareSighting>();

  public observe(detection: LateSentryDetectionRecord): { isArrivingAtLivePace: boolean } {
    const sighting = { detectedAt: detection.detectedAt.getTime(), receivedAt: detection.receivedAt.getTime() };
    const previous = this.lastSightingByVin.get(detection.vin);

    this.rememberNewest(detection.vin, previous, sighting);
    return { isArrivingAtLivePace: previous !== undefined && this.isLivePace(previous, sighting) };
  }

  private rememberNewest(vin: string, previous: AwareSighting | undefined, sighting: AwareSighting): void {
    if (previous === undefined || sighting.detectedAt >= previous.detectedAt) {
      this.lastSightingByVin.set(vin, sighting);
    }
  }

  private isLivePace(previous: AwareSighting, sighting: AwareSighting): boolean {
    const detectedGapMs = sighting.detectedAt - previous.detectedAt;
    const receivedGapMs = sighting.receivedAt - previous.receivedAt;

    return detectedGapMs > 0 && receivedGapMs >= detectedGapMs * LIVE_PACE_MIN_RATIO && Math.abs(receivedGapMs - detectedGapMs) <= LIVE_PACE_MAX_LAG_CHANGE_MS;
  }
}
