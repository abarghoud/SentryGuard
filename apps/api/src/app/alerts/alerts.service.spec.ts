import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { AlertEvent, AlertEventNotificationStatus, AlertEventSeverity, AlertEventType } from '../../entities/alert-event.entity';
import { AlertsService } from './alerts.service';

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
      beforeEach(() => {
        mockAlertEventRepository.find.mockResolvedValue([
          {
            created_at: new Date('2026-09-11T20:00:00Z'),
            id: fakeAlertId,
            muted: true,
            severity: AlertEventSeverity.Warning,
            type: AlertEventType.Sentry,
            vehicle_display_name: 'My Tesla',
            vin: 'VIN-1',
          } as AlertEvent,
        ]);
      });

      it('should return the mapped alerts including the muted property', async () => {
        const result = await service.listForUser(fakeUserId);
        expect(result).toStrictEqual([
          {
            created_at: new Date('2026-09-11T20:00:00Z'),
            id: fakeAlertId,
            muted: true,
            severity: AlertEventSeverity.Warning,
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
    describe('When recording an alert with default muted flag', () => {
      let result: string;

      beforeEach(async () => {
        mockAlertEventRepository.save.mockResolvedValue({ id: fakeAlertId });
        mockAlertEventRepository.find.mockResolvedValue([]);
        result = await service.record(fakeUserId, 'VIN-1', AlertEventType.Sentry, AlertEventSeverity.Warning, 'My Tesla');
      });

      it('should return the created alert id', () => {
        expect(result).toBe(fakeAlertId);
      });

      it('should create the alert with muted set to false', () => {
        expect(mockAlertEventRepository.create).toHaveBeenCalledWith(
          expect.objectContaining({ muted: false })
        );
      });
    });

    describe('When recording an alert with muted set to true', () => {
      beforeEach(async () => {
        mockAlertEventRepository.save.mockResolvedValue({ id: fakeAlertId });
        mockAlertEventRepository.find.mockResolvedValue([]);
        await service.record(fakeUserId, 'VIN-1', AlertEventType.Sentry, AlertEventSeverity.Warning, 'My Tesla', true);
      });

      it('should create the alert with muted set to true', () => {
        expect(mockAlertEventRepository.create).toHaveBeenCalledWith(
          expect.objectContaining({ muted: true })
        );
      });
    });
  });
  describe('The recordAlreadyNotified() method', () => {
    describe('When the user was already notified of the alert another way', () => {
      let result: string;

      beforeEach(async () => {
        mockAlertEventRepository.save.mockResolvedValue({ id: fakeAlertId });
        mockAlertEventRepository.find.mockResolvedValue([]);
        result = await service.recordAlreadyNotified(fakeUserId, 'VIN-1', AlertEventType.Sentry, AlertEventSeverity.Warning, 'My Tesla', true);
      });

      it('should return the created alert id', () => {
        expect(result).toBe(fakeAlertId);
      });

      it('should store it as sent, so the notification sweep never sends it again', () => {
        expect(mockAlertEventRepository.create).toHaveBeenCalledWith({
          muted: true,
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
});
