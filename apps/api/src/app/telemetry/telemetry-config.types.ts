import { QuietLocationOwner } from '../alerts/quiet-locations/quiet-location.types';

/**
 * Delete telemetry configuration response
 */
export interface DeleteTelemetryConfigResponse {
  success: boolean;
  message: string;
}

export interface TelemetryFieldConfig {
  interval_seconds: number;
  resend_interval_seconds?: number;
}

export interface TelemetryFieldPatch {
  fieldsToDelete: string[];
  fieldsToUpsert: Record<string, TelemetryFieldConfig>;
}

export interface LocationAwareTelemetryPatch extends TelemetryFieldPatch {
  hasMonitoring: boolean;
  pendingOwner?: QuietLocationOwner;
  userId: string;
  vin: string;
}

/**
 * Telemetry configuration from Tesla API
 */
export interface TelemetryConfig {
  config: {
    hostname: string;
    ca: string;
    fields: {
      [key: string]: TelemetryFieldConfig;
    };
    [key: string]: unknown;
  } | null;
  key_paired?: boolean;
  vehicle_command_protocol_required?: boolean;
  [key: string]: unknown;
}

/**
 * Telemetry configuration request payload
 */
export interface TelemetryConfigRequest {
  config: {
    ca: string;
    hostname: string;
    port: number;
    fields: Record<string, TelemetryFieldConfig>;
  };
  vins: string[];
}

/**
 * Tesla API generic response wrapper
 */
export interface TeslaApiResponse<T = unknown> {
  response: T;
  [key: string]: unknown;
}

export interface SkippedVehicle {
  vin: string;
  reason: SkippedVehicleReason;
}

export type SkippedVehicleReason =
  | 'missing_key'
  | 'unsupported_hardware'
  | 'unsupported_firmware'
  | 'max_configs'
  | string;

type SkippedVehiclesMap = Partial<Record<SkippedVehicleReason, string[]>>;

export interface FleetTelemetryConfigResponse {
  skipped_vehicles?: SkippedVehiclesMap;
  [key: string]: unknown;
}

export interface ConfigureTelemetryResult {
  success: boolean;
  skippedVehicle?: SkippedVehicle | null;
  response?: TeslaApiResponse<FleetTelemetryConfigResponse>;
}

export interface TeslaVehicle {
  vin: string;
  display_name: string;
  vehicle_state?: {
    car_type?: string;
  };
}

export interface TeslaVehicleWithStatus extends TeslaVehicle {
  sentry_mode_monitoring_enabled: boolean;
  break_in_monitoring_enabled: boolean;
  break_in_offensive_response: string;
  break_in_auto_sentry_mode_enabled: boolean;
  sentry_alert_sound: string;
  break_in_alert_sound: string;
  break_in_sensitivity: string;
  break_in_reaction_delay_seconds: number;
  quiet_at_home: boolean;
  quiet_at_work: boolean;
  quiet_at_favorites: boolean;
  quiet_includes_break_in: boolean;
  key_paired: boolean;
  vehicle_command_protocol_required?: boolean;
}
