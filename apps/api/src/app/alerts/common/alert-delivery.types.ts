import { AlertEventSeverity, AlertEventType } from '../../../entities/alert-event.entity';
import { TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { AlertSuppressionReason } from '../enums/alert-suppression-reason.enum';
import { ChannelOutcomeStatus } from './channel-outcome-status.enum';

export interface AlertDispatchConfig {
  telemetryMessage: TelemetryMessage;
  alertName: string;
  detectedAt?: Date;
  latencyLabel: string;
  reactionDelayMs?: number;
  severity: AlertEventSeverity;
  type: AlertEventType;
}

export interface RecordedAlert {
  alertEventId: string;
  detectedAt: Date;
  isMuted: boolean;
  suppressionReason: AlertSuppressionReason | null;
  userId: string;
}

export interface ChannelOutcome {
  error?: unknown;
  status: ChannelOutcomeStatus;
}

export interface DeliveryOutcomes {
  expo: ChannelOutcome;
  telegram: ChannelOutcome;
}
