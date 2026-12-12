import { Logger } from '@nestjs/common';
import { mock, MockProxy } from 'jest-mock-extended';

import { AlertEventSeverity, AlertEventType } from '../../../entities/alert-event.entity';
import { NotificationsService } from '../../notifications/notifications.service';
import { TelegramChatThrottledError } from '../../telegram/telegram-chat-throttled.error';
import { AlertNotificationStateService } from '../alert-notification-state.service';
import { NotificationChannel } from '../enums/notification-channel.enum';
import { AlertChannelDeliveryService } from './alert-channel-delivery.service';
import { AlertNotifierPayload, AlertNotifierRegistry } from './alert-notifier.registry';
import { ChannelOutcomeStatus } from './channel-outcome-status.enum';
import { VehicleAlertSoundResolverService } from './vehicle-alert-sound-resolver.service';
import { AlertSound } from '../enums/alert-sound.enum';

describe('The AlertChannelDeliveryService class', () => {
  const payload: AlertNotifierPayload = {
    alertEventId: 'alert-1',
    correlationId: 'corr-1',
    detectedAt: new Date('2026-12-11T10:46:00.000Z'),
    severity: AlertEventSeverity.Warning,
    type: AlertEventType.Sentry,
    userId: 'user-1',
    vin: 'VIN-1',
  };
  const connectionReset = Object.assign(new Error('request to https://api.telegram.org/bot123456:SECRET-token/sendMessage failed'), {
    code: 'ECONNRESET',
    name: 'FetchError',
  });

  let notificationsService: MockProxy<NotificationsService>;
  let registry: MockProxy<AlertNotifierRegistry>;
  let soundResolver: MockProxy<VehicleAlertSoundResolverService>;
  let stateService: MockProxy<AlertNotificationStateService>;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let service: AlertChannelDeliveryService;

  const deliver = (alreadyDelivered: NotificationChannel[] = []) =>
    service.deliver(payload, 'en', new Set(alreadyDelivered));

  beforeEach(() => {
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    notificationsService = mock<NotificationsService>();
    notificationsService.shouldSendTelegram.mockResolvedValue(true);
    notificationsService.sendPushAlert.mockResolvedValue(true);
    registry = mock<AlertNotifierRegistry>();
    registry.notify.mockResolvedValue(true);
    soundResolver = mock<VehicleAlertSoundResolverService>();
    soundResolver.resolve.mockResolvedValue(AlertSound.SentrySiren);
    stateService = mock<AlertNotificationStateService>();
    service = new AlertChannelDeliveryService(notificationsService, registry, soundResolver, stateService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('The deliver() method', () => {
    describe('When both channels deliver', () => {
      it('should not log any failure', async () => {
        await deliver();

        expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('Failed to send'));
      });
    });

    describe('When Telegram fails after Expo delivered', () => {
      beforeEach(async () => {
        registry.notify.mockRejectedValue(connectionReset);

        await deliver();
      });

      it('should log the Telegram failure as a warning', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to send sentry alert to user: user-1'));
      });

      it('should describe the failure by its error code', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('code=ECONNRESET'));
      });

      it('should not leak the bot token', () => {
        expect(warnSpy.mock.calls.flat().join(' ')).not.toContain('SECRET-token');
      });

      it('should not log the failure as an error', () => {
        expect(errorSpy).not.toHaveBeenCalled();
      });
    });

    describe('When Telegram fails and Expo delivers only afterwards', () => {
      beforeEach(async () => {
        let resolvePush: (isDelivered: boolean) => void = () => undefined;
        notificationsService.sendPushAlert.mockReturnValue(new Promise<boolean>((resolve) => { resolvePush = resolve; }));
        registry.notify.mockRejectedValue(connectionReset);

        const pending = deliver();
        await new Promise((resolve) => setImmediate(resolve));
        resolvePush(true);
        await pending;
      });

      it('should still log the Telegram failure as a warning', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to send sentry alert to user: user-1'));
      });

      it('should not log the failure as an error', () => {
        expect(errorSpy).not.toHaveBeenCalled();
      });
    });

    describe('When Telegram fails after Expo delivered an earlier attempt', () => {
      beforeEach(async () => {
        registry.notify.mockRejectedValue(connectionReset);

        await deliver([NotificationChannel.Expo]);
      });

      it('should log the Telegram failure as a warning', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to send sentry alert to user: user-1'));
      });

      it('should not log the failure as an error', () => {
        expect(errorSpy).not.toHaveBeenCalled();
      });
    });

    describe('When Telegram fails and Expo has nothing to send to', () => {
      beforeEach(async () => {
        notificationsService.sendPushAlert.mockResolvedValue(false);
        registry.notify.mockRejectedValue(connectionReset);

        await deliver();
      });

      it('should log the Telegram failure as an error', () => {
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to send sentry alert to user: user-1'));
      });
    });

    describe('When Telegram and Expo both fail', () => {
      beforeEach(async () => {
        notificationsService.sendPushAlert.mockRejectedValue(new Error('Service Unavailable'));
        registry.notify.mockRejectedValue(connectionReset);

        await deliver();
      });

      it('should log the Telegram failure as an error', () => {
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to send sentry alert to user: user-1'));
      });
    });

    describe('When Telegram defers the alert because the chat is busy and nothing else delivered', () => {
      beforeEach(async () => {
        notificationsService.sendPushAlert.mockResolvedValue(false);
        registry.notify.mockRejectedValue(new TelegramChatThrottledError('chat-1', 3000));

        await deliver();
      });

      it('should log the deferral as a warning', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to send sentry alert to user: user-1'));
      });

      it('should not log it as an error', () => {
        expect(errorSpy).not.toHaveBeenCalled();
      });
    });

    describe('When only Expo fails', () => {
      it('should leave the report of the Expo failure to the push service', async () => {
        notificationsService.sendPushAlert.mockRejectedValue(new Error('Service Unavailable'));

        await deliver();

        expect(errorSpy).not.toHaveBeenCalledWith(expect.stringContaining('Failed to send'));
      });
    });

    describe('When Telegram fails', () => {
      it('should report the failed outcome to the caller', async () => {
        registry.notify.mockRejectedValue(connectionReset);

        const outcomes = await deliver();

        expect(outcomes.telegram.status).toBe(ChannelOutcomeStatus.Failed);
      });
    });
  });
});
