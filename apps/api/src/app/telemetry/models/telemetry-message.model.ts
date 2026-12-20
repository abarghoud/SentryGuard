import { IsArray, IsString, IsBoolean, IsOptional, ValidateNested, IsEnum, IsDateString, ArrayMinSize, IsObject, Matches } from 'class-validator';
import { Type } from 'class-transformer';
import { QUIET_PLACE_TELEMETRY_FIELDS } from '../../alerts/quiet-locations/quiet-place.config';

export enum SentryModeState {
  Off = 'SentryModeStateOff',
  Aware = 'SentryModeStateAware',
  Idle = 'SentryModeStateIdle',
  Armed = 'SentryModeStateArmed',
  Panic = 'SentryModeStatePanic',
  Quiet = 'SentryModeStateQuiet',
  Unknown = 'Unknown',
}

export interface TelemetryDoorValue {
  [door: string]: boolean;
}

const STRING_TO_SENTRY_MODE_MAP: Record<string, SentryModeState> = {
  'Off': SentryModeState.Off,
  'Aware': SentryModeState.Aware,
  'Idle': SentryModeState.Idle,
  'Armed': SentryModeState.Armed,
  'Panic': SentryModeState.Panic,
  'Quiet': SentryModeState.Quiet,
  'Unknown': SentryModeState.Unknown,
};

const CENTER_DISPLAY_OWNER_ACTIVITY_STATES = new Set([
  'DisplayStateAccessory',
  'Accessory',
  'DisplayStateOn',
  'On',
  'DisplayStateDriving',
  'Driving',
]);

export class TelemetryValue {
  @IsOptional()
  @IsString()
  stringValue?: string;

  @IsOptional()
  @IsEnum(SentryModeState)
  sentryModeStateValue?: SentryModeState;

  @IsOptional()
  @IsString()
  displayStateValue?: string;

  @IsOptional()
  @IsString()
  chargePortLatchValue?: string;

  @IsOptional()
  @IsBoolean()
  booleanValue?: boolean;

  @IsOptional()
  @IsString()
  doorsValue?: string;

  @IsOptional()
  @IsObject()
  doorValue?: TelemetryDoorValue;
}

export class TelemetryDatum {
  @IsString()
  key!: string;

  @IsObject()
  @ValidateNested()
  @Type(() => TelemetryValue)
  value!: TelemetryValue;
}

export class TelemetryMessage {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TelemetryDatum)
  @ArrayMinSize(1)
  data!: TelemetryDatum[];

  @IsDateString()
  createdAt!: string;

  @Matches(/^[A-HJ-NPR-Z0-9]{17}$/, { message: 'VIN must be a valid 17-character ISO 3779 alphanumeric string' })
  vin!: string;

  @IsBoolean()
  isResend!: boolean;

  @IsOptional()
  @IsString()
  correlationId?: string;

  validateContainsSentryMode(): boolean {
    return this.data.some(datum => datum.key === 'SentryMode');
  }

  validateContainsCenterDisplay(): boolean {
    return this.data.some(datum => datum.key === 'CenterDisplay');
  }

  validateContainsAnyMonitoredField(): boolean {
    const monitoredKeys = new Set([
      'SentryMode',
      'CenterDisplay',
      'ChargePortLatch',
      'Locked',
      'DoorState',
      ...Object.values(QUIET_PLACE_TELEMETRY_FIELDS),
    ]);
    return this.data.some(datum => monitoredKeys.has(datum.key));
  }

  validateSentryModeValue(): boolean {
    const sentryDatum = this.data.find(d => d.key === 'SentryMode');
    if (!sentryDatum) return false;

    const { sentryModeStateValue, stringValue } = sentryDatum.value;

    if (sentryModeStateValue !== undefined) {
      return Object.values(SentryModeState).includes(sentryModeStateValue);
    }

    if (stringValue !== undefined && stringValue !== null) {
      return stringValue in STRING_TO_SENTRY_MODE_MAP;
    }

    return false;
  }

  getSentryModeState(): SentryModeState | null {
    const sentryDatum = this.data.find(d => d.key === 'SentryMode');
    if (!sentryDatum) return null;

    const { sentryModeStateValue, stringValue } = sentryDatum.value;

    if (sentryModeStateValue !== undefined) {
      return sentryModeStateValue;
    }

    if (stringValue !== undefined && stringValue !== null && stringValue in STRING_TO_SENTRY_MODE_MAP) {
      return STRING_TO_SENTRY_MODE_MAP[stringValue];
    }

    return null;
  }

  getBooleanValue(key: string): boolean | null {
    const datum = this.data.find(d => d.key === key);
    if (!datum) return null;

    const { booleanValue, stringValue } = datum.value;

    if (typeof booleanValue === 'boolean') return booleanValue;
    if (stringValue === 'true') return true;
    if (stringValue === 'false') return false;

    return null;
  }

  isCenterDisplayLocked(): boolean {
    const displayDatum = this.data.find(d => d.key === 'CenterDisplay');
    if (!displayDatum) return false;

    const { displayStateValue, stringValue } = displayDatum.value;
    const value = displayStateValue ?? stringValue;
    return value === 'DisplayStateLock' || value === 'Lock';
  }

  isCenterDisplayOwnerActivity(): boolean {
    const displayDatum = this.data.find(d => d.key === 'CenterDisplay');
    if (!displayDatum) return false;

    const { displayStateValue, stringValue } = displayDatum.value;
    const value = displayStateValue ?? stringValue;
    return value !== undefined && CENTER_DISPLAY_OWNER_ACTIVITY_STATES.has(value);
  }

  extractOpenDoors(): string[] {
    return this.data
      .filter(d => d.key === 'DoorState')
      .flatMap(({ value }) => {
        if (value.doorValue) {
          return Object.entries(value.doorValue)
            .filter(([, isOpen]) => isOpen === true)
            .map(([door]) => door);
        }

        const door = value.doorsValue ?? value.stringValue;
        return door ? [door] : [];
      });
  }

  calculateEndToEndLatency(): number | null {
    if (!this.createdAt || !this.correlationId) {
      return null;
    }

    try {
      const eventTime = new Date(this.createdAt).getTime();
      const currentTime = Date.now();
      return currentTime - eventTime;
    } catch {
      return null;
    }
  }

  isProcessingDelayed(processingTimeMs: number, thresholdMs = 1000): boolean {
    return processingTimeMs > thresholdMs;
  }
}
