import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull, Not } from 'typeorm';

import { AlertEvent, AlertEventNotificationStatus, AlertEventSeverity, AlertEventType } from '../../entities/alert-event.entity';
import { AlertEventDto, AlertsService } from './alerts.service';
import { AlertSuppressionReason } from './enums/alert-suppression-reason.enum';

describe('The AlertsService class', () => {
  const fakeUserId = 'user-123';
  const fakeAlertId = '4c1f1a52-7a44-4d2b-9b3f-9a9f0b7f6e21';

  let service: AlertsService;
  const mockAlertEventRepository = {
    create: jest.fn(),
    delete: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AlertsService,
        { provide: getRepositoryToken(AlertEvent), useValue: mockAlertEventRepository },
      ],
    }).compile();

    service = module.get<AlertsService>(AlertsService);
    jest.clearAllMocks();
  });

  describe('The listForUser() method', () => {
    describe('When listing alerts for a user', () => {
      const deliveredAlert = {
        created_at: new Date('2026-09-11T20:00:00Z'),
        id: fakeAlertId,
        severity: AlertEventSeverity.Warning,
        type: AlertEventType.Sentry,
        vehicle_display_name: 'My Tesla',
        vin: 'VIN-1',
      } as AlertEvent;
      const suppressedAlert = {
        ...deliveredAlert,
        created_at: new Date('2026-09-11T21:00:00Z'),
        id: 'muted-alert-id',
        suppression_reason: AlertSuppressionReason.Muted,
      } as AlertEvent;
      let result: AlertEventDto[];

      beforeEach(async () => {
        mockAlertEventRepository.find.mockResolvedValueOnce([deliveredAlert]).mockResolvedValueOnce([suppressedAlert]);

        result = await service.listForUser(fakeUserId);
      });

      it('should read the 50 latest delivered alerts', () => {
        expect(mockAlertEventRepository.find).toHaveBeenCalledWith({
          order: { created_at: 'DESC' },
          take: 50,
          where: { suppression_reason: IsNull(), userId: fakeUserId },
        });
      });

      it('should read the 50 latest suppressed alerts on their own, so they never push delivered alerts out', () => {
        expect(mockAlertEventRepository.find).toHaveBeenCalledWith({
          order: { created_at: 'DESC' },
          take: 50,
          where: { suppression_reason: Not(IsNull()), userId: fakeUserId },
        });
      });

      it('should return both lists from the newest, with the muted and suppression properties', () => {
        expect(result).toStrictEqual([
          {
            created_at: new Date('2026-09-11T21:00:00Z'),
            id: 'muted-alert-id',
            muted: true,
            severity: AlertEventSeverity.Warning,
            suppression_reason: AlertSuppressionReason.Muted,
            type: AlertEventType.Sentry,
            vehicle_display_name: 'My Tesla',
            vin: 'VIN-1',
          },
          {
            created_at: new Date('2026-09-11T20:00:00Z'),
            id: fakeAlertId,
            muted: false,
            severity: AlertEventSeverity.Warning,
            suppression_reason: null,
            type: AlertEventType.Sentry,
            vehicle_display_name: 'My Tesla',
            vin: 'VIN-1',
          },
        ]);
      });
    });
  });

  describe('The clearForUser() method', () => {
    describe('When clearing the alerts of a user', () => {
      beforeEach(async () => {
        await service.clearForUser(fakeUserId);
      });

      it('should delete every alert of this user only', () => {
        expect(mockAlertEventRepository.delete).toHaveBeenCalledWith({ userId: fakeUserId });
      });
    });
  });

  describe('The deleteForUser() method', () => {
    describe('When deleting a single alert', () => {
      beforeEach(async () => {
        await service.deleteForUser(fakeUserId, fakeAlertId);
      });

      it('should scope the deletion to the alert id and the user', () => {
        expect(mockAlertEventRepository.delete).toHaveBeenCalledWith({ id: fakeAlertId, userId: fakeUserId });
      });
    });
  });

  describe('The record() method', () => {
    describe('When recording an alert to deliver', () => {
      let result: string;

      beforeEach(async () => {
        mockAlertEventRepository.save.mockResolvedValue({ id: fakeAlertId });
        mockAlertEventRepository.find.mockResolvedValue([]);
        result = await service.record(fakeUserId, 'VIN-1', AlertEventType.Sentry, AlertEventSeverity.Warning, 'My Tesla');
      });

      it('should return the created alert id', () => {
        expect(result).toBe(fakeAlertId);
      });

      it('should store it as pending, without any suppression', () => {
        expect(mockAlertEventRepository.create).toHaveBeenCalledWith({
          muted: false,
          notification_status: AlertEventNotificationStatus.Pending,
          severity: AlertEventSeverity.Warning,
          type: AlertEventType.Sentry,
          userId: fakeUserId,
          vehicle_display_name: 'My Tesla',
          vin: 'VIN-1',
        });
      });
    });
  });
  describe('The recordAlreadyNotified() method', () => {
    describe('When the user was already notified of the alert another way', () => {
      let result: string;

      beforeEach(async () => {
        mockAlertEventRepository.save.mockResolvedValue({ id: fakeAlertId });
        mockAlertEventRepository.find.mockResolvedValue([]);
        result = await service.recordAlreadyNotified(fakeUserId, 'VIN-1', AlertEventType.Sentry, AlertEventSeverity.Warning, 'My Tesla');
      });

      it('should return the created alert id', () => {
        expect(result).toBe(fakeAlertId);
      });

      it('should store it as sent, so the notification sweep never sends it again', () => {
        expect(mockAlertEventRepository.create).toHaveBeenCalledWith({
          muted: false,
          notification_status: AlertEventNotificationStatus.Sent,
          severity: AlertEventSeverity.Warning,
          type: AlertEventType.Sentry,
          userId: fakeUserId,
          vehicle_display_name: 'My Tesla',
          vin: 'VIN-1',
        });
      });
    });
  });

  describe('The recordSuppressed() method', () => {
    describe('When an alert is not sent because the vehicle is at a quiet location', () => {
      beforeEach(async () => {
        mockAlertEventRepository.save.mockResolvedValue({ id: fakeAlertId });
        mockAlertEventRepository.find.mockResolvedValue([]);
        await service.recordSuppressed(fakeUserId, 'VIN-1', AlertEventType.Sentry, AlertEventSeverity.Warning, AlertSuppressionReason.QuietLocation, 'My Tesla');
      });

      it('should store it as sent with its suppression reason, so the notification sweep never sends it', () => {
        expect(mockAlertEventRepository.create).toHaveBeenCalledWith({
          muted: false,
          notification_status: AlertEventNotificationStatus.Sent,
          severity: AlertEventSeverity.Warning,
          suppression_reason: AlertSuppressionReason.QuietLocation,
          type: AlertEventType.Sentry,
          userId: fakeUserId,
          vehicle_display_name: 'My Tesla',
          vin: 'VIN-1',
        });
      });

      it('should only prune old alerts among the suppressed ones', () => {
        expect(mockAlertEventRepository.find).toHaveBeenCalledWith(
          expect.objectContaining({ skip: 50, where: expect.objectContaining({ suppression_reason: Not(IsNull()) }) })
        );
      });
    });
  });

  describe('The recordSuppressed() method, for a muted user', () => {
    beforeEach(async () => {
      mockAlertEventRepository.save.mockResolvedValue({ id: fakeAlertId });
      mockAlertEventRepository.find.mockResolvedValue([]);
      await service.recordSuppressed(fakeUserId, 'VIN-1', AlertEventType.Sentry, AlertEventSeverity.Warning, AlertSuppressionReason.Muted, 'My Tesla');
    });

    it('should keep the muted flag in step with the suppression reason', () => {
      expect(mockAlertEventRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ muted: true, suppression_reason: AlertSuppressionReason.Muted })
      );
    });
  });

  describe('The record() method, pruning old alerts', () => {
    beforeEach(async () => {
      mockAlertEventRepository.save.mockResolvedValue({ id: fakeAlertId });
      mockAlertEventRepository.find.mockResolvedValue([]);
      await service.record(fakeUserId, 'VIN-1', AlertEventType.Sentry, AlertEventSeverity.Warning, 'My Tesla');
    });

    it('should only prune old alerts among the delivered ones', () => {
      expect(mockAlertEventRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 50, where: expect.objectContaining({ suppression_reason: IsNull() }) })
      );
    });
  });
});
