import { Logger } from '@nestjs/common';
import { mock, MockProxy } from 'jest-mock-extended';

import { KafkaLogContextService } from '../../../common/services/kafka-log-context.service';
import { AlertEventSeverity, AlertEventType } from '../../../entities/alert-event.entity';
import { NotificationQueueService } from '../../notifications/notification-queue.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { TelegramService } from '../../telegram/telegram.service';
import { UserLanguageService } from '../../user/user-language.service';
import { AlertsService } from '../alerts.service';
import { AlertSuppressionReason } from '../enums/alert-suppression-reason.enum';
import { VehicleOwnerRepositoryRequirements } from '../interfaces/vehicle-owner-repository.requirements';
import { LateSentrySummaryNotifier } from './late-sentry-summary-notifier.service';
import { LateSentrySummary } from './late-sentry-summary.types';

describe('The LateSentrySummaryNotifier class', () => {
  const fakeVin = 'XP7YGCEKXSB596540';
  const summary: LateSentrySummary = {
    claimId: '6f1c2f8e-1b9e-4a55-9a0b-2f7c1d4e8a10',
    detectionCount: 112,
    firstDetectedAt: new Date('2026-12-03T03:08:15.000Z'),
    lastDetectedAt: new Date('2026-12-03T11:21:37.000Z'),
    vin: fakeVin,
  };
  let vehicleOwnerRepository: MockProxy<VehicleOwnerRepositoryRequirements>;
  let userLanguageService: MockProxy<UserLanguageService>;
  let notificationsService: MockProxy<NotificationsService>;
  let telegramService: MockProxy<TelegramService>;
  let alertsService: MockProxy<AlertsService>;
  let notificationQueueService: MockProxy<NotificationQueueService>;
  let kafkaLogContextService: MockProxy<KafkaLogContextService>;
  let service: LateSentrySummaryNotifier;

  beforeEach(() => {
    vehicleOwnerRepository = mock<VehicleOwnerRepositoryRequirements>();
    vehicleOwnerRepository.findOwnersByVin.mockResolvedValue([{ displayName: 'Ma Tesla', userId: 'user-1' }]);
    userLanguageService = mock<UserLanguageService>();
    userLanguageService.getUserLanguage.mockResolvedValue('fr');
    notificationsService = mock<NotificationsService>();
    notificationsService.sendLateSentrySummaryPush.mockResolvedValue({ isDelivered: true });
    notificationsService.shouldSendTelegram.mockResolvedValue(true);
    notificationsService.isMuted.mockResolvedValue(false);
    telegramService = mock<TelegramService>();
    telegramService.sendLateSentrySummary.mockResolvedValue({ isDelivered: true });
    alertsService = mock<AlertsService>();
    alertsService.recordAlreadyNotified.mockResolvedValue('alert-1');
    notificationQueueService = mock<NotificationQueueService>();
    notificationQueueService.hasRoomFor.mockReturnValue(true);
    notificationQueueService.enqueue.mockImplementation((task: () => Promise<void>) => {
      void task().catch(() => undefined);
      return true;
    });
    kafkaLogContextService = mock<KafkaLogContextService>();
    kafkaLogContextService.runWithContext.mockImplementation(async (_context: unknown, callback: () => Promise<unknown>) => await callback());
    service = new LateSentrySummaryNotifier(
      vehicleOwnerRepository,
      userLanguageService,
      notificationsService,
      telegramService,
      alertsService,
      notificationQueueService,
      kafkaLogContextService
    );
  });

  describe('The notify() method', () => {
    describe('When two users share the vehicle', () => {
      beforeEach(async () => {
        vehicleOwnerRepository.findOwnersByVin.mockResolvedValue([
          { displayName: 'Ma Tesla', userId: 'user-1' },
          { displayName: 'Notre Tesla', userId: 'user-2' },
        ]);

        await service.notify(summary);
      });

      it('should queue a notice for the first owner', () => {
        expect(notificationQueueService.enqueue).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ label: 'late_sentry_summary:user-1' }));
      });

      it('should queue a notice for the second owner', () => {
        expect(notificationQueueService.enqueue).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ label: 'late_sentry_summary:user-2' }));
      });
    });

    describe('When the owner accepts push and Telegram', () => {
      let result: { isNotified: boolean };

      beforeEach(async () => {
        result = await service.notify(summary);
      });

      it('should push the summary under the vehicle name, in the owner language', () => {
        expect(notificationsService.sendLateSentrySummaryPush).toHaveBeenCalledWith({
          summary,
          userId: 'user-1',
          userLanguage: 'fr',
          vehicleName: 'Ma Tesla',
        });
      });

      it('should send the summary over Telegram', () => {
        expect(telegramService.sendLateSentrySummary).toHaveBeenCalledWith('user-1', summary, 'fr', 'Ma Tesla');
      });

      it('should leave one line in the owner alert history', () => {
        expect(alertsService.recordAlreadyNotified).toHaveBeenCalledWith('user-1', fakeVin, AlertEventType.Sentry, AlertEventSeverity.Warning, 'Ma Tesla');
      });

      it('should report the summary as notified', () => {
        expect(result).toStrictEqual({ isNotified: true });
      });
    });

    describe('When the owner muted notifications', () => {
      beforeEach(async () => {
        notificationsService.isMuted.mockResolvedValue(true);

        await service.notify(summary);
      });

      it('should record the history line as suppressed by the mute', () => {
        expect(alertsService.recordSuppressed).toHaveBeenCalledWith(
          'user-1',
          fakeVin,
          AlertEventType.Sentry,
          AlertEventSeverity.Warning,
          AlertSuppressionReason.Muted,
          'Ma Tesla'
        );
      });

      it('should not record it as a notified alert', () => {
        expect(alertsService.recordAlreadyNotified).not.toHaveBeenCalled();
      });
    });

    describe('When the owner did not name the vehicle', () => {
      beforeEach(async () => {
        vehicleOwnerRepository.findOwnersByVin.mockResolvedValue([{ userId: 'user-1' }]);

        await service.notify(summary);
      });

      it('should name the vehicle by its VIN in the push', () => {
        expect(notificationsService.sendLateSentrySummaryPush).toHaveBeenCalledWith(expect.objectContaining({ vehicleName: fakeVin }));
      });
    });

    describe('When the owner turned Telegram off', () => {
      beforeEach(async () => {
        notificationsService.shouldSendTelegram.mockResolvedValue(false);

        await service.notify(summary);
      });

      it('should not send the summary over Telegram', () => {
        expect(telegramService.sendLateSentrySummary).not.toHaveBeenCalled();
      });
    });

    describe('When the push fails', () => {
      let warnSpy: jest.SpyInstance;
      let result: { isNotified: boolean };

      beforeEach(async () => {
        warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        notificationsService.sendLateSentrySummaryPush.mockRejectedValue(new Error('Expo unavailable'));

        result = await service.notify(summary);
      });

      afterEach(() => {
        warnSpy.mockRestore();
      });

      it('should still send the summary over Telegram', () => {
        expect(telegramService.sendLateSentrySummary).toHaveBeenCalledTimes(1);
      });

      it('should log which channel failed', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/\[SENTRY_LATE_SUMMARY\].*push:failed/));
      });

      it('should still report the summary as notified, since it was attempted', () => {
        expect(result).toStrictEqual({ isNotified: true });
      });
    });

    describe('When the history line cannot be written', () => {
      let warnSpy: jest.SpyInstance;
      let result: { isNotified: boolean };

      beforeEach(async () => {
        warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        alertsService.recordAlreadyNotified.mockRejectedValue(new Error('connection terminated'));

        result = await service.notify(summary);
      });

      afterEach(() => {
        warnSpy.mockRestore();
      });

      it('should still report the summary as notified', () => {
        expect(result).toStrictEqual({ isNotified: true });
      });

      it('should log that the history line is missing', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[SENTRY_LATE_SUMMARY_ERROR]'));
      });
    });

    describe('When the notification queue has no room for every owner notice', () => {
      let result: { isNotified: boolean };

      beforeEach(async () => {
        vehicleOwnerRepository.findOwnersByVin.mockResolvedValue([
          { displayName: 'Ma Tesla', userId: 'user-1' },
          { displayName: 'Notre Tesla', userId: 'user-2' },
        ]);
        notificationQueueService.hasRoomFor.mockReturnValue(false);

        result = await service.notify(summary);
      });

      it('should ask room for one notice per owner', () => {
        expect(notificationQueueService.hasRoomFor).toHaveBeenCalledWith(2);
      });

      it('should queue no notice at all, so no owner gets it twice later', () => {
        expect(notificationQueueService.enqueue).not.toHaveBeenCalled();
      });

      it('should report the summary as not notified, so its detections are kept', () => {
        expect(result).toStrictEqual({ isNotified: false });
      });
    });

    describe('When the language of one of two co-owners cannot be read', () => {
      let act: () => Promise<{ isNotified: boolean }>;

      beforeEach(() => {
        vehicleOwnerRepository.findOwnersByVin.mockResolvedValue([
          { displayName: 'Ma Tesla', userId: 'user-1' },
          { displayName: 'Notre Tesla', userId: 'user-2' },
        ]);
        userLanguageService.getUserLanguage.mockImplementation(async (userId: string) => {
          if (userId === 'user-2') {
            throw new Error('connection terminated');
          }
          return 'fr';
        });
        act = () => service.notify(summary);
      });

      it('should fail so the summary waits for its claim to expire', async () => {
        await expect(act()).rejects.toThrow('connection terminated');
      });

      it('should queue no notice at all, so the first owner does not get it twice later', async () => {
        await Promise.allSettled([act()]);

        expect(notificationQueueService.enqueue).not.toHaveBeenCalled();
      });
    });

    describe('When the notice of one of two co-owners fails while it runs', () => {
      let result: { isNotified: boolean };
      let warnSpy: jest.SpyInstance;

      beforeEach(async () => {
        warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        vehicleOwnerRepository.findOwnersByVin.mockResolvedValue([
          { displayName: 'Ma Tesla', userId: 'user-1' },
          { displayName: 'Notre Tesla', userId: 'user-2' },
        ]);
        kafkaLogContextService.runWithContext.mockImplementationOnce(async () => {
          throw new Error('log context unavailable');
        });

        result = await service.notify(summary);
      });

      afterEach(() => {
        warnSpy.mockRestore();
      });

      it('should still report the summary as notified, so the other owner does not get it twice', () => {
        expect(result).toStrictEqual({ isNotified: true });
      });

      it('should log the owner whose notice failed', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[SENTRY_LATE_SUMMARY_ERROR]'));
      });
    });
  });
});
