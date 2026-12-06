import { Test, TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { mock, MockProxy } from 'jest-mock-extended';
import { SentryAlertHandlerService } from './sentry-alert-handler.service';
import { VehicleAlertNotifierService } from '../common/vehicle-alert-notifier.service';
import { LateSentryBacklog } from './late-sentry-backlog.service';

import { TelemetryMessage, SentryModeState } from '../../telemetry/models/telemetry-message.model';

describe('The SentryAlertHandlerService class', () => {
  let service: SentryAlertHandlerService;

  let mockAlertNotifier: MockProxy<VehicleAlertNotifierService>;
  let mockLateSentryBacklog: MockProxy<LateSentryBacklog>;
  beforeEach(async () => {
    mockAlertNotifier = mock<VehicleAlertNotifierService>();
    mockLateSentryBacklog = mock<LateSentryBacklog>();
    mockLateSentryBacklog.deferIfLate.mockResolvedValue({ isDeferred: false });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SentryAlertHandlerService,
        { provide: VehicleAlertNotifierService, useValue: mockAlertNotifier },
        { provide: LateSentryBacklog, useValue: mockLateSentryBacklog },
      ]
    }).compile();

    service = module.get<SentryAlertHandlerService>(SentryAlertHandlerService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('The handle method', () => {
    describe('when message does not contain valid SentryMode', () => {
      it('should skip message without SentryMode', async () => {
        const invalidMessage = plainToInstance(TelemetryMessage, {
          data: [{ key: 'OtherField', value: { stringValue: 'value' } }],
          createdAt: '2025-01-21T10:00:00.000Z',
          vin: 'TEST_VIN_123',
          isResend: false
        });

        await service.handle(invalidMessage);

        expect(mockAlertNotifier.dispatch).not.toHaveBeenCalled();
      });

      it('should skip message with null SentryMode value', async () => {
        const invalidMessage = plainToInstance(TelemetryMessage, {
          data: [{ key: 'SentryMode', value: { sentryModeStateValue: null } }],
          createdAt: '2025-01-21T10:00:00.000Z',
          vin: 'TEST_VIN_123',
          isResend: false
        });

        await service.handle(invalidMessage);

        expect(mockAlertNotifier.dispatch).not.toHaveBeenCalled();
      });

      it('should skip message with invalid sentryModeStateValue', async () => {
        const invalidMessage = plainToInstance(TelemetryMessage, {
          data: [{ key: 'SentryMode', value: { sentryModeStateValue: 'InvalidState' } }],
          createdAt: '2025-01-21T10:00:00.000Z',
          vin: 'TEST_VIN_123',
          isResend: false
        });

        await service.handle(invalidMessage);

        expect(mockAlertNotifier.dispatch).not.toHaveBeenCalled();
      });
    });

    describe('when SentryMode is not Aware', () => {
      it('should not dispatch alert', async () => {
        const message = plainToInstance(TelemetryMessage, {
          data: [
            {
              key: 'SentryMode',
              value: { sentryModeStateValue: SentryModeState.Off }
            }
          ],
          createdAt: '2025-01-21T10:00:00.000Z',
          vin: 'TEST_VIN_123',
          isResend: false
        });

        await service.handle(message);

        expect(mockAlertNotifier.dispatch).not.toHaveBeenCalled();
      });

      it('should not check whether the message arrived late', async () => {
        const message = plainToInstance(TelemetryMessage, {
          data: [{ key: 'SentryMode', value: { sentryModeStateValue: SentryModeState.Armed } }],
          createdAt: '2025-01-21T10:00:00.000Z',
          vin: 'TEST_VIN_123',
          isResend: false
        });

        await service.handle(message);

        expect(mockLateSentryBacklog.deferIfLate).not.toHaveBeenCalled();
      });
    });

    describe('When SentryMode is Aware but the Aware is held back for the late summary', () => {
      let message: TelemetryMessage;

      beforeEach(async () => {
        message = plainToInstance(TelemetryMessage, {
          data: [{ key: 'SentryMode', value: { sentryModeStateValue: SentryModeState.Aware } }],
          createdAt: '2025-01-21T03:08:15.000Z',
          vin: 'TEST_VIN_123',
          isResend: false
        });
        mockLateSentryBacklog.deferIfLate.mockResolvedValue({ isDeferred: true });

        await service.handle(message);
      });

      it('should offer the Aware to the late summary', () => {
        expect(mockLateSentryBacklog.deferIfLate).toHaveBeenCalledWith(message);
      });

      it('should not send a real-time alert', () => {
        expect(mockAlertNotifier.dispatch).not.toHaveBeenCalled();
      });
    });

    describe('when SentryMode is Aware', () => {
      let baseTelemetryMessage: TelemetryMessage;

      beforeEach(() => {
        baseTelemetryMessage = plainToInstance(TelemetryMessage, {
          data: [
            {
              key: 'SentryMode',
              value: { sentryModeStateValue: 'SentryModeStateAware' }
            }
          ],
          createdAt: '2025-01-21T10:00:00.000Z',
          vin: 'TEST_VIN_123',
          isResend: false
        });
        mockAlertNotifier.dispatch.mockResolvedValue({ userIds: ['user-1'] });
      });

      it('should dispatch alert via alertNotifier', async () => {
        await service.handle(baseTelemetryMessage);

        expect(mockAlertNotifier.dispatch).toHaveBeenCalledWith(expect.objectContaining({
          telemetryMessage: baseTelemetryMessage,
          alertName: 'SENTRY_ALERT',
          latencyLabel: 'SENTRY_LATENCY',
        }));
      });
    });
  });
});
