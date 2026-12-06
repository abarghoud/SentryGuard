import { findDueVins, summariseDetections } from './late-sentry-summary.util';
import { LateSentryDetectionRecord } from './late-sentry-summary.types';

describe('The late Sentry summary rules', () => {
  const firstVin = 'XP7YGCEKXSB596540';
  const secondVin = 'XP7YGCER6TB844202';
  const settledBefore = new Date('2026-12-03T11:26:25.000Z');
  const heldSince = new Date('2026-12-03T11:17:25.000Z');

  const buildDetection = (vin: string, detectedAt: string, receivedAt: string): LateSentryDetectionRecord => ({
    detectedAt: new Date(detectedAt),
    receivedAt: new Date(receivedAt),
    vin,
  });

  describe('The findDueVins() function', () => {
    describe('When a vehicle received nothing for a minute', () => {
      it('should be due', () => {
        const detections = [
          buildDetection(firstVin, '2026-12-03T03:08:15.000Z', '2026-12-03T11:25:00.000Z'),
          buildDetection(firstVin, '2026-12-03T03:09:25.000Z', '2026-12-03T11:26:25.000Z'),
        ];

        expect(findDueVins(detections, settledBefore, heldSince)).toStrictEqual([firstVin]);
      });
    });

    describe('When a vehicle is still sending late detections', () => {
      it('should not be due yet', () => {
        const detections = [
          buildDetection(firstVin, '2026-12-03T03:08:15.000Z', '2026-12-03T11:25:00.000Z'),
          buildDetection(firstVin, '2026-12-03T03:09:25.000Z', '2026-12-03T11:27:00.000Z'),
        ];

        expect(findDueVins(detections, settledBefore, heldSince)).toStrictEqual([]);
      });
    });

    describe('When a vehicle keeps sending but its first detection has waited ten minutes', () => {
      it('should be due anyway', () => {
        const detections = [
          buildDetection(firstVin, '2026-12-03T03:08:15.000Z', '2026-12-03T11:17:25.000Z'),
          buildDetection(firstVin, '2026-12-03T03:09:25.000Z', '2026-12-03T11:27:00.000Z'),
        ];

        expect(findDueVins(detections, settledBefore, heldSince)).toStrictEqual([firstVin]);
      });
    });

    describe('When one vehicle is quiet and another still sends', () => {
      it('should only return the quiet one', () => {
        const detections = [
          buildDetection(firstVin, '2026-12-03T03:08:15.000Z', '2026-12-03T11:27:00.000Z'),
          buildDetection(secondVin, '2026-12-03T10:00:00.000Z', '2026-12-03T11:20:00.000Z'),
        ];

        expect(findDueVins(detections, settledBefore, heldSince)).toStrictEqual([secondVin]);
      });
    });

    describe('When nothing is waiting', () => {
      it('should return no vehicle', () => {
        expect(findDueVins([], settledBefore, heldSince)).toStrictEqual([]);
      });
    });
  });

  describe('The summariseDetections() function', () => {
    describe('When detections of two vehicles were claimed', () => {
      it('should count them and keep the first and last detection time of each vehicle', () => {
        const detections = [
          buildDetection(firstVin, '2026-12-03T05:00:00.000Z', '2026-12-03T11:25:00.000Z'),
          buildDetection(secondVin, '2026-12-03T10:00:00.000Z', '2026-12-03T11:20:00.000Z'),
          buildDetection(firstVin, '2026-12-03T03:08:15.000Z', '2026-12-03T11:25:01.000Z'),
          buildDetection(firstVin, '2026-12-03T11:21:37.000Z', '2026-12-03T11:25:02.000Z'),
        ];

        expect(summariseDetections(detections, 'claim-1')).toStrictEqual([
          {
            claimId: 'claim-1',
            detectionCount: 3,
            firstDetectedAt: new Date('2026-12-03T03:08:15.000Z'),
            lastDetectedAt: new Date('2026-12-03T11:21:37.000Z'),
            vin: firstVin,
          },
          {
            claimId: 'claim-1',
            detectionCount: 1,
            firstDetectedAt: new Date('2026-12-03T10:00:00.000Z'),
            lastDetectedAt: new Date('2026-12-03T10:00:00.000Z'),
            vin: secondVin,
          },
        ]);
      });
    });

    describe('When nothing was claimed', () => {
      it('should return no summary', () => {
        expect(summariseDetections([], 'claim-1')).toStrictEqual([]);
      });
    });
  });
});
