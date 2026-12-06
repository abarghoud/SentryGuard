import { LateSentryDetectionRecord, LateSentrySummary } from './late-sentry-summary.types';

export function findDueVins(detections: LateSentryDetectionRecord[], settledBefore: Date, heldSince: Date): string[] {
  return [...groupByVin(detections)]
    .filter(([, vinDetections]) => isDue(vinDetections, settledBefore, heldSince))
    .map(([vin]) => vin);
}

export function summariseDetections(detections: LateSentryDetectionRecord[], claimId: string): LateSentrySummary[] {
  return [...groupByVin(detections)].map(([vin, vinDetections]) => toSummary(vin, vinDetections, claimId));
}

function isDue(detections: LateSentryDetectionRecord[], settledBefore: Date, heldSince: Date): boolean {
  const receivedTimes = detections.map((detection) => detection.receivedAt.getTime());

  return Math.max(...receivedTimes) <= settledBefore.getTime() || Math.min(...receivedTimes) <= heldSince.getTime();
}

function toSummary(vin: string, detections: LateSentryDetectionRecord[], claimId: string): LateSentrySummary {
  const detectedTimes = detections.map((detection) => detection.detectedAt.getTime());

  return {
    claimId,
    detectionCount: detections.length,
    firstDetectedAt: new Date(Math.min(...detectedTimes)),
    lastDetectedAt: new Date(Math.max(...detectedTimes)),
    vin,
  };
}

function groupByVin(detections: LateSentryDetectionRecord[]): Map<string, LateSentryDetectionRecord[]> {
  const detectionsByVin = new Map<string, LateSentryDetectionRecord[]>();

  detections.forEach((detection) => detectionsByVin.set(detection.vin, [...(detectionsByVin.get(detection.vin) ?? []), detection]));
  return detectionsByVin;
}
