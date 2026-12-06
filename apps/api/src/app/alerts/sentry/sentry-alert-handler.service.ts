import { Injectable } from '@nestjs/common';

import { TelemetryEventHandler } from '../../telemetry/interfaces/telemetry-event-handler.interface';
import { SentryModeState, TelemetryMessage } from '../../telemetry/models/telemetry-message.model';
import { VehicleAlertNotifierService } from '../common/vehicle-alert-notifier.service';
import { AlertEventSeverity, AlertEventType } from '../../../entities/alert-event.entity';
import { LateSentryBacklog } from './late-sentry-backlog.service';

@Injectable()
export class SentryAlertHandlerService implements TelemetryEventHandler {
  constructor(
    private readonly alertNotifier: VehicleAlertNotifierService,
    private readonly lateSentryBacklog: LateSentryBacklog,
  ) {}

  public async handle(telemetryMessage: TelemetryMessage): Promise<void> {
    const sentryModeState = telemetryMessage.getSentryModeState();

    if (sentryModeState === SentryModeState.Panic) {
      await this.dispatchPanicAlert(telemetryMessage);
    } else if (sentryModeState === SentryModeState.Aware) {
      await this.handleAware(telemetryMessage);
    }
  }

  private async handleAware(telemetryMessage: TelemetryMessage): Promise<void> {
    if ((await this.lateSentryBacklog.deferIfLate(telemetryMessage)).isDeferred) {
      return;
    }

    await this.dispatchSentryAlert(telemetryMessage);
  }

  private async dispatchSentryAlert(telemetryMessage: TelemetryMessage): Promise<void> {
    await this.alertNotifier.dispatch({
      telemetryMessage,
      alertName: 'SENTRY_ALERT',
      latencyLabel: 'SENTRY_LATENCY',
      severity: AlertEventSeverity.Warning,
      type: AlertEventType.Sentry,
    });
  }

  private async dispatchPanicAlert(telemetryMessage: TelemetryMessage): Promise<void> {
    const panicAlert = { latencyLabel: 'SENTRY_PANIC_LATENCY', telemetryMessage, type: AlertEventType.Panic };

    await this.alertNotifier.dispatch(
      this.lateSentryBacklog.assessLateness(telemetryMessage).isLate
        ? { ...panicAlert, alertName: 'SENTRY_LATE_PANIC_ALERT', detectedAt: new Date(telemetryMessage.createdAt), severity: AlertEventSeverity.Warning }
        : { ...panicAlert, alertName: 'SENTRY_PANIC_ALERT', severity: AlertEventSeverity.Critical }
    );
  }
}
