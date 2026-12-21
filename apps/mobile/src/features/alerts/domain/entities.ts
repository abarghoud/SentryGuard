export enum AlertEventSeverity {
  Critical = 'critical',
  Warning = 'warning',
}

export enum AlertEventType {
  BreakIn = 'break_in',
  Panic = 'panic',
  Sentry = 'sentry',
}

export enum AlertSuppressionReason {
  Muted = 'muted',
  QuietLocation = 'quiet_location',
}

export interface AlertSuppressionBadge {
  detailKey: string;
  icon: 'bell.slash.fill' | 'moon.fill';
  labelKey: string;
}

export interface AlertEvent {
  created_at: string;
  id: string;
  muted?: boolean;
  severity: AlertEventSeverity;
  suppression_reason?: AlertSuppressionReason | null;
  type: AlertEventType;
  vehicle_display_name?: string | null;
  vin: string;
}
