export enum AlertEventSeverity {
  Critical = 'critical',
  Warning = 'warning',
}

export enum AlertEventType {
  BreakIn = 'break_in',
  Panic = 'panic',
  Sentry = 'sentry',
}

export interface AlertEvent {
  created_at: string;
  id: string;
  muted?: boolean;
  severity: AlertEventSeverity;
  type: AlertEventType;
  vehicle_display_name?: string | null;
  vin: string;
}
