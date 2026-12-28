import 'reflect-metadata';
import { plainToClass } from 'class-transformer';
import { TelemetryMessage, SentryModeState } from './telemetry-message.model';

describe('TelemetryMessage Model', () => {
  describe('ValidatedTelemetryMessage', () => {
    it('should validate message containing SentryMode', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { stringValue: 'Off' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const hasSentryMode = message.validateContainsSentryMode();

      expect(hasSentryMode).toBe(true);
    });

    it('should reject message without SentryMode', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'OtherField', value: { stringValue: 'value' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const hasSentryMode = message.validateContainsSentryMode();

      expect(hasSentryMode).toBe(false);
    });


    it('should reject SentryMode with invalid string value', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { stringValue: 'Invalid' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const isValid = message.validateSentryModeValue();

      expect(isValid).toBe(false);
    });

    it('should handle SentryMode with null stringValue', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { stringValue: null } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const isValid = message.validateSentryModeValue();

      expect(isValid).toBe(false);
    });

    it('should handle SentryMode with undefined stringValue', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: {} }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const isValid = message.validateSentryModeValue();

      expect(isValid).toBe(false);
    });


    it('should return false when validateSentryModeValue is called on message without SentryMode', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'OtherField', value: { stringValue: 'value' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const isValid = message.validateSentryModeValue();

      expect(isValid).toBe(false);
    });

    it('should validate SentryMode with sentryModeStateValue enum', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { sentryModeStateValue: SentryModeState.Off } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const isValid = message.validateSentryModeValue();

      expect(isValid).toBe(true);
    });

    it('should validate SentryMode with sentryModeStateValue raw string (mapped)', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { sentryModeStateValue: SentryModeState.Off } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const isValid = message.validateSentryModeValue();

      expect(isValid).toBe(true);
    });

    it('should reject SentryMode with invalid sentryModeStateValue raw string', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { sentryModeStateValue: 'InvalidState' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const isValid = message.validateSentryModeValue();

      expect(isValid).toBe(false);
    });

    it('should validate SentryMode with valid stringValue', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { stringValue: 'Armed' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const isValid = message.validateSentryModeValue();

      expect(isValid).toBe(true);
    });

    it('should validate SentryMode with valid stringValue "Aware"', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { stringValue: 'Aware' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const isValid = message.validateSentryModeValue();

      expect(isValid).toBe(true);
    });

    it('should reject SentryMode with invalid stringValue', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { stringValue: 'InvalidState' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const isValid = message.validateSentryModeValue();

      expect(isValid).toBe(false);
    });

    it('should return correct SentryModeState from sentryModeStateValue', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { sentryModeStateValue: SentryModeState.Aware } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const sentryMode = message.getSentryModeState();

      expect(sentryMode).toBe(SentryModeState.Aware);
    });

    it('should return correct SentryModeState from stringValue', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { stringValue: 'Armed' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const sentryMode = message.getSentryModeState();

      expect(sentryMode).toBe(SentryModeState.Armed);
    });

    it('should return null when getSentryModeState is called on message without SentryMode', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'OtherField', value: { stringValue: 'value' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const sentryMode = message.getSentryModeState();

      expect(sentryMode).toBe(null);
    });

    it('should return null when getSentryModeState is called with invalid stringValue', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { stringValue: 'InvalidState' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: 'LRWRGCEGXHR312345',
        isResend: false
      });

      const sentryMode = message.getSentryModeState();

      expect(sentryMode).toBe(null);
    });
  });

  describe('CenterDisplay methods', () => {
    it('should validate message containing CenterDisplay', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'CenterDisplay', value: { displayStateValue: 'DisplayStateLock' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.validateContainsCenterDisplay()).toBe(true);
    });

    it('should return true for isCenterDisplayLocked if displayStateValue is DisplayStateLock', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'CenterDisplay', value: { displayStateValue: 'DisplayStateLock' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.isCenterDisplayLocked()).toBe(true);
    });

    it('should fallback to stringValue if displayStateValue is absent', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'CenterDisplay', value: { stringValue: 'Lock' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.isCenterDisplayLocked()).toBe(true);
    });

    it('should return false if CenterDisplay is present but not Lock', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'CenterDisplay', value: { stringValue: 'DisplayStateDog' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.isCenterDisplayLocked()).toBe(false);
    });

    it('should return false if CenterDisplay is not present', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { stringValue: 'Off' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.isCenterDisplayLocked()).toBe(false);
    });

    it.each(['DisplayStateAccessory', 'DisplayStateOn', 'DisplayStateDriving'])('should return true for owner activity state %s', (state) => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'CenterDisplay', value: { displayStateValue: state } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.isCenterDisplayOwnerActivity()).toBe(true);
    });

    it('should return false for DisplayStateOff owner activity state', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'CenterDisplay', value: { displayStateValue: 'DisplayStateOff' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.isCenterDisplayOwnerActivity()).toBe(false);
    });
  });

  describe('DoorState methods', () => {
    it('should return the doorsValue of every DoorState datum', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [
          { key: 'DoorState', value: { doorsValue: 'DoorTrunk' } },
          { key: 'DoorState', value: { doorsValue: 'DoorFrunk' } },
        ],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.extractOpenDoors()).toStrictEqual(['DoorTrunk', 'DoorFrunk']);
    });

    it('should fallback to stringValue if doorsValue is absent', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'DoorState', value: { stringValue: 'DoorTrunk' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.extractOpenDoors()).toStrictEqual(['DoorTrunk']);
    });

    it('should return open doors from the doorValue object', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{
          key: 'DoorState',
          value: {
            doorValue: {
              DriverFront: false,
              PassengerRear: true,
              TrunkRear: false,
            },
          },
        }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.extractOpenDoors()).toStrictEqual(['PassengerRear']);
    });

    it('should return an empty array when no DoorState datum is present', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'SentryMode', value: { stringValue: 'Off' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.extractOpenDoors()).toStrictEqual([]);
    });

    it('should validate message containing only DoorState as monitored field', () => {
      const message = plainToClass(TelemetryMessage, {
        data: [{ key: 'DoorState', value: { doorsValue: 'DoorTrunk' } }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

      expect(message.validateContainsAnyMonitoredField()).toBe(true);
    });
  });

  describe('The getBooleanValue() method', () => {
    const buildMessage = (value: Record<string, unknown>): TelemetryMessage =>
      plainToClass(TelemetryMessage, {
        data: [{ key: 'LocatedAtHome', value }],
        createdAt: '2025-11-26T16:57:07.330713028Z',
        vin: '123',
        isResend: false
      });

    it('should return the boolean value when the datum carries a booleanValue', () => {
      expect(buildMessage({ booleanValue: true }).getBooleanValue('LocatedAtHome')).toBe(true);
    });

    it('should parse a "false" stringValue as false', () => {
      expect(buildMessage({ stringValue: 'false' }).getBooleanValue('LocatedAtHome')).toBe(false);
    });

    it('should return null when the datum is not a boolean', () => {
      expect(buildMessage({ stringValue: 'Invalid' }).getBooleanValue('LocatedAtHome')).toBeNull();
    });

    it('should return null when the key is absent', () => {
      expect(buildMessage({ booleanValue: true }).getBooleanValue('LocatedAtWork')).toBeNull();
    });

    it('should treat location context fields as monitored fields', () => {
      expect(buildMessage({ booleanValue: true }).validateContainsAnyMonitoredField()).toBe(true);
    });
  });

});
