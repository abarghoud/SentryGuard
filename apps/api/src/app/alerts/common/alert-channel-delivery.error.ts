import { NotificationChannel } from '../enums/notification-channel.enum';

export class AlertChannelDeliveryError extends Error {
  constructor(
    message: string,
    public readonly deliveredChannels: NotificationChannel[],
    public readonly isDeferral = false
  ) {
    super(message);
    this.name = 'AlertChannelDeliveryError';
  }
}
