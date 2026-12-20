import { Vehicle } from '../../entities/vehicle.entity';
import { DEFAULT_ALERT_SOUND } from '../alerts/enums/alert-sound.enum';
import { DEFAULT_BREAK_IN_REACTION_DELAY_SECONDS, DEFAULT_BREAK_IN_SENSITIVITY } from '../alerts/enums/break-in-sensitivity.enum';
import { TelemetryConfig, TeslaVehicle, TeslaVehicleWithStatus } from './telemetry-config.types';

export class VehicleWithStatusBuilder {
  constructor(
    private readonly teslaVehicle: TeslaVehicle,
    private readonly dbVehicle: Vehicle | undefined,
    private readonly telemetryConfig: TelemetryConfig | null | undefined
  ) {}

  public build(): TeslaVehicleWithStatus {
    const { dbVehicle, telemetryConfig } = this;

    return {
      ...this.teslaVehicle,
      sentry_mode_monitoring_enabled: dbVehicle?.sentry_mode_monitoring_enabled ?? false,
      break_in_monitoring_enabled: dbVehicle?.break_in_monitoring_enabled ?? false,
      break_in_offensive_response: dbVehicle?.break_in_offensive_response ?? 'DISABLED',
      break_in_auto_sentry_mode_enabled: dbVehicle?.break_in_auto_sentry_mode_enabled ?? false,
      sentry_alert_sound: dbVehicle?.sentry_alert_sound ?? DEFAULT_ALERT_SOUND,
      break_in_alert_sound: dbVehicle?.break_in_alert_sound ?? DEFAULT_ALERT_SOUND,
      break_in_sensitivity: dbVehicle?.break_in_sensitivity ?? DEFAULT_BREAK_IN_SENSITIVITY,
      break_in_reaction_delay_seconds: dbVehicle?.break_in_reaction_delay_seconds ?? DEFAULT_BREAK_IN_REACTION_DELAY_SECONDS,
      quiet_at_home: dbVehicle?.quiet_at_home ?? false,
      quiet_at_work: dbVehicle?.quiet_at_work ?? false,
      quiet_at_favorites: dbVehicle?.quiet_at_favorites ?? false,
      quiet_includes_break_in: dbVehicle?.quiet_includes_break_in ?? false,
      key_paired: telemetryConfig?.key_paired ?? false,
      vehicle_command_protocol_required: telemetryConfig?.vehicle_command_protocol_required,
    };
  }
}
