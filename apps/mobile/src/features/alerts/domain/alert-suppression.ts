import { AlertEvent, AlertSuppressionBadge, AlertSuppressionReason } from './entities';

export class AlertSuppression {
  private static readonly badges: Record<AlertSuppressionReason, AlertSuppressionBadge> = {
    [AlertSuppressionReason.Muted]: {
      detailKey: 'alerts.detail.notificationMuted',
      icon: 'bell.slash.fill',
      labelKey: 'alerts.muted',
    },
    [AlertSuppressionReason.QuietLocation]: {
      detailKey: 'alerts.detail.notificationQuietLocation',
      icon: 'moon.fill',
      labelKey: 'alerts.quietLocation',
    },
  };

  public constructor(private readonly alert: AlertEvent) {}

  public findReason(): AlertSuppressionReason | null {
    if (this.alert.suppression_reason) {
      return this.alert.suppression_reason;
    }

    return this.alert.muted ? AlertSuppressionReason.Muted : null;
  }

  public isMuted(): boolean {
    return this.findReason() === AlertSuppressionReason.Muted;
  }

  public isQuietLocation(): boolean {
    return this.findReason() === AlertSuppressionReason.QuietLocation;
  }

  public findBadge(): AlertSuppressionBadge | null {
    const reason = this.findReason();

    return reason === null ? null : AlertSuppression.badges[reason];
  }
}
