import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { mock, MockProxy } from 'jest-mock-extended';
import { TelegramError } from 'telegraf';
import { TelegramService } from './telegram.service';
import { TelegramMessageSender } from './telegram-message-sender.service';
import { TelegramChatThrottle } from './telegram-chat-throttle.service';
import { TelegramChatThrottledError } from './telegram-chat-throttled.error';
import { TelegramSendFailurePolicy } from './telegram-send-failure-policy.service';
import { TelegramDeliveryResult } from './telegram.types';
import { TelegramBotService } from './telegram-bot.service';
import { TelegramMuteService } from './telegram-mute.service';
import { TelegramContextService } from './telegram-context.service';
import { TelegramBotUpdateService } from './telegram-bot-update.service';
import { telegramFailureHandler } from './interfaces/telegram-failure-handler.interface';
import type { ITelegramFailureHandler } from './interfaces/telegram-failure-handler.interface';
import { telegramRetryManager } from './telegram-retry-manager.token';
import { RetryManager } from '../shared/retry-manager.service';
import { CounterMeasure } from '../alerts/enums/counter-measure.enum';
import { LateSentrySummary } from '../alerts/sentry/late-sentry-summary.types';

jest.mock('../../i18n', () => ({
  __esModule: true,
  default: {
    t: jest.fn((key: string, options?: any) => {
      const translations: Record<string, Record<string, string>> = {
        en: {
          'TESLA SENTRY ALERT': 'TESLA SENTRY ALERT',
          Vehicle: 'Vehicle',
          'Sentry Mode activated - Check your vehicle!':
            'Sentry Mode activated - Check your vehicle!',
        },
        fr: {
          'TESLA SENTRY ALERT': 'ALERTE SENTRY TESLA',
          Vehicle: 'Véhicule',
          'Sentry Mode activated - Check your vehicle!':
            'Mode Sentry activé - Vérifiez votre véhicule!',
        },
      };
      const lng = options?.lng || 'en';
      return translations[lng]?.[key] || key;
    }),
  },
}));

describe('The TelegramService class', () => {
  const fakeChatId = 'chat-123';
  const fakeUserId = 'user-123';

  let service: TelegramService;

  const mockTelegramBotService: MockProxy<TelegramBotService> = mock<TelegramBotService>();
  const mockTelegramMuteService: MockProxy<TelegramMuteService> = mock<TelegramMuteService>();
  const mockTelegramContextService: MockProxy<TelegramContextService> = mock<TelegramContextService>();
  const mockTelegramBotUpdateService: MockProxy<TelegramBotUpdateService> = mock<TelegramBotUpdateService>();
  const mockTelegramFailureHandler: MockProxy<ITelegramFailureHandler> = mock<ITelegramFailureHandler>();
  const mockRetryManager: MockProxy<RetryManager> = mock<RetryManager>();

  beforeEach(async () => {
    mockTelegramMuteService.checkIsNotificationMuted.mockResolvedValue(false);
    mockTelegramContextService.getChatIdFromUserId.mockResolvedValue(fakeChatId);
    mockTelegramBotUpdateService.ensureUserIsUpToDate.mockResolvedValue(undefined);
    mockTelegramFailureHandler.canHandle.mockReturnValue(false);
    mockTelegramFailureHandler.handleFailure.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TelegramService,
        TelegramMessageSender,
        TelegramChatThrottle,
        TelegramSendFailurePolicy,
        { provide: TelegramBotService, useValue: mockTelegramBotService },
        { provide: TelegramMuteService, useValue: mockTelegramMuteService },
        { provide: TelegramContextService, useValue: mockTelegramContextService },
        { provide: TelegramBotUpdateService, useValue: mockTelegramBotUpdateService },
        { provide: telegramFailureHandler, useValue: mockTelegramFailureHandler },
        { provide: telegramRetryManager, useValue: mockRetryManager },
      ],
    }).compile();

    service = module.get<TelegramService>(TelegramService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('The sendSentryAlert() method', () => {
    const alertInfo = { vin: 'TEST123456' };

    describe('When the user is muted', () => {
      beforeEach(() => {
        mockTelegramMuteService.checkIsNotificationMuted.mockResolvedValue(true);
      });

      it('should return false without sending a message', async () => {
        const result = await service.sendSentryAlert(fakeUserId, alertInfo, 'en');

        expect(result).toBe(false);
        expect(mockTelegramBotService.sendMessage).not.toHaveBeenCalled();
      });
    });

    describe('When no chat_id is found for the user', () => {
      beforeEach(() => {
        mockTelegramContextService.getChatIdFromUserId.mockResolvedValue(null);
      });

      it('should return false without sending a message', async () => {
        const result = await service.sendSentryAlert(fakeUserId, alertInfo, 'en');

        expect(result).toBe(false);
        expect(mockTelegramBotService.sendMessage).not.toHaveBeenCalled();
      });
    });

    describe('When alert is sent in English with VIN only', () => {
      beforeEach(() => {
        mockTelegramBotService.sendMessage.mockResolvedValue(true);
      });

      it('should send the message to the resolved chat_id', async () => {
        await service.sendSentryAlert(fakeUserId, alertInfo, 'en');

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(
          fakeChatId,
          expect.stringContaining('TESLA SENTRY ALERT'),
          undefined,
          expect.any(AbortSignal),
          false
        );
      });

      it('should include the VIN in the message', async () => {
        await service.sendSentryAlert(fakeUserId, alertInfo, 'en');

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(
          fakeChatId,
          expect.stringContaining('TEST123456'),
          undefined,
          expect.any(AbortSignal),
          false
        );
      });

      it('should call ensureUserIsUpToDate before sending', async () => {
        await service.sendSentryAlert(fakeUserId, alertInfo, 'en');

        expect(mockTelegramBotUpdateService.ensureUserIsUpToDate).toHaveBeenCalledWith(fakeUserId, fakeChatId, 'en');
      });
    });

    describe('When alert is sent in French with a display name', () => {
      const frAlertInfo = { vin: 'TEST123456', display_name: 'Mon Tesla' };

      beforeEach(() => {
        mockTelegramBotService.sendMessage.mockResolvedValue(true);
      });

      it('should use translated strings', async () => {
        await service.sendSentryAlert(fakeUserId, frAlertInfo, 'fr');

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(
          fakeChatId,
          expect.stringContaining('ALERTE SENTRY TESLA'),
          undefined,
          expect.any(AbortSignal),
          false
        );
      });

      it('should display the display_name instead of VIN', async () => {
        await service.sendSentryAlert(fakeUserId, frAlertInfo, 'fr');

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(
          fakeChatId,
          expect.stringContaining('Mon Tesla'),
          undefined,
          expect.any(AbortSignal),
          false
        );
      });

      it('should not include the VIN when display_name is provided', async () => {
        await service.sendSentryAlert(fakeUserId, frAlertInfo, 'fr');

        expect(mockTelegramBotService.sendMessage).not.toHaveBeenCalledWith(
          fakeChatId,
          expect.stringContaining('TEST123456'),
          undefined,
          expect.any(AbortSignal),
          false
        );
      });
    });

    describe('When the alert is delivered hours after it was detected', () => {
      it('should tell the user that the alert is late', async () => {
        mockTelegramBotService.sendMessage.mockResolvedValue(true);

        await service.sendSentryAlert(fakeUserId, { ...alertInfo, detectedAt: new Date(Date.now() - 3 * 3_600_000) }, 'en');

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(
          fakeChatId,
          expect.stringContaining('Delayed alert'),
          undefined,
          expect.any(AbortSignal),
          false
        );
      });
    });

    describe('When the alert is delivered right after it was detected', () => {
      it('should not mention any delay', async () => {
        mockTelegramBotService.sendMessage.mockResolvedValue(true);

        await service.sendSentryAlert(fakeUserId, { ...alertInfo, detectedAt: new Date(Date.now() - 30_000) }, 'en');

        expect(mockTelegramBotService.sendMessage).not.toHaveBeenCalledWith(
          fakeChatId,
          expect.stringContaining('Delayed alert'),
          undefined,
          expect.any(AbortSignal),
          false
        );
      });
    });

    describe('When the failure handler can handle the error', () => {
      it('should call handleFailure and return false', async () => {
        const testError = new Error('Forbidden: bot was blocked by the user');

        mockTelegramBotService.sendMessage.mockRejectedValue(testError);
        mockTelegramFailureHandler.canHandle.mockReturnValue(true);

        const result = await service.sendSentryAlert(fakeUserId, alertInfo, 'en');

        expect(mockTelegramFailureHandler.canHandle).toHaveBeenCalledWith(testError);
        expect(mockTelegramFailureHandler.handleFailure).toHaveBeenCalledWith(testError, fakeUserId);
        expect(result).toBe(false);
      });
    });

    describe('When the bot UI update fails because the bot is blocked', () => {
      const blockedBotError = new Error('403: Forbidden: bot was blocked by the user');

      let result: boolean;

      beforeEach(async () => {
        mockTelegramBotUpdateService.ensureUserIsUpToDate.mockRejectedValue(blockedBotError);
        mockTelegramFailureHandler.canHandle.mockReturnValue(true);
        mockTelegramFailureHandler.handleFailure.mockResolvedValue(undefined);

        result = await service.sendSentryAlert(fakeUserId, alertInfo, 'en');
      });

      afterEach(() => {
        mockTelegramBotUpdateService.ensureUserIsUpToDate.mockResolvedValue(undefined);
      });

      it('should route the error to the failure handler', () => {
        expect(mockTelegramFailureHandler.handleFailure).toHaveBeenCalledWith(
          blockedBotError,
          fakeUserId
        );
      });

      it('should return false instead of throwing', () => {
        expect(result).toBe(false);
      });

      it('should not attempt to send the alert', () => {
        expect(mockTelegramBotService.sendMessage).not.toHaveBeenCalled();
      });
    });

    describe('When the rejection is not an Error instance', () => {
      let act: () => Promise<boolean>;

      beforeEach(() => {
        mockTelegramBotService.sendMessage.mockRejectedValue('403: Forbidden');
        act = () => service.sendSentryAlert(fakeUserId, alertInfo, 'en');
      });

      it('should propagate the original rejection unchanged', async () => {
        await expect(act()).rejects.toBe('403: Forbidden');
      });

      it('should not ask the failure handler to inspect it', async () => {
        await expect(act()).rejects.toBeDefined();
        expect(mockTelegramFailureHandler.canHandle).not.toHaveBeenCalled();
      });
    });

    describe('When the failure handler cannot handle the error', () => {
      it('should rethrow the error', async () => {
        const testError = new Error('Unknown error');

        mockTelegramBotService.sendMessage.mockRejectedValue(testError);
        mockTelegramFailureHandler.canHandle.mockReturnValue(false);

        await expect(service.sendSentryAlert(fakeUserId, alertInfo, 'en')).rejects.toThrow(testError);

        expect(mockTelegramFailureHandler.handleFailure).not.toHaveBeenCalled();
        expect(mockRetryManager.addToRetry).not.toHaveBeenCalled();
      });
    });

    describe('When the error is a retryable TelegramError', () => {
      it('should schedule a retry for 429 Too Many Requests and return false', async () => {
        const telegramError = new TelegramError({ error_code: 429, description: 'Too Many Requests' });

        mockTelegramBotService.sendMessage.mockRejectedValue(telegramError);

        const result = await service.sendSentryAlert(fakeUserId, alertInfo, 'en');

        expect(result).toBe(false);
        expect(mockRetryManager.addToRetry).toHaveBeenCalledWith(
          expect.any(Function),
          telegramError,
          expect.stringMatching(/^telegram-alert-user-123-\d+$/)
        );
      });

      it('should schedule a retry for 502 Bad Gateway and return false', async () => {
        const telegramError = new TelegramError({ error_code: 502, description: 'Bad Gateway' });

        mockTelegramBotService.sendMessage.mockRejectedValue(telegramError);

        const result = await service.sendSentryAlert(fakeUserId, alertInfo, 'en');

        expect(result).toBe(false);
        expect(mockRetryManager.addToRetry).toHaveBeenCalledTimes(1);
      });

      it('should rethrow the error when retry scheduling is disabled', async () => {
        const telegramError = new TelegramError({ error_code: 429, description: 'Too Many Requests' });

        mockTelegramBotService.sendMessage.mockRejectedValue(telegramError);

        await expect(service.sendSentryAlert(fakeUserId, alertInfo, 'en', undefined, false)).rejects.toThrow(telegramError);
        expect(mockRetryManager.addToRetry).not.toHaveBeenCalled();
      });
    });

    describe('When the error is a non-retryable TelegramError', () => {
      it('should throw the error', async () => {
        const telegramError = new TelegramError({ error_code: 400, description: 'Bad Request' });

        mockTelegramBotService.sendMessage.mockRejectedValue(telegramError);

        await expect(service.sendSentryAlert(fakeUserId, alertInfo, 'en')).rejects.toThrow(telegramError);

        expect(mockRetryManager.addToRetry).not.toHaveBeenCalled();
      });
    });

    describe('When the error is a retryable network error', () => {
      it('should schedule a retry for ETIMEDOUT and return false', async () => {
        const networkError = new Error('connect ETIMEDOUT 149.154.167.220:443');

        mockTelegramBotService.sendMessage.mockRejectedValue(networkError);

        const result = await service.sendSentryAlert(fakeUserId, alertInfo, 'en');

        expect(result).toBe(false);
        expect(mockRetryManager.addToRetry).toHaveBeenCalledWith(
          expect.any(Function),
          networkError,
          expect.stringMatching(/^telegram-alert-user-123-\d+$/)
        );
      });

      it('should schedule a retry for ECONNRESET and return false', async () => {
        const networkError = new Error('read ECONNRESET');

        mockTelegramBotService.sendMessage.mockRejectedValue(networkError);

        const result = await service.sendSentryAlert(fakeUserId, alertInfo, 'en');

        expect(result).toBe(false);
        expect(mockRetryManager.addToRetry).toHaveBeenCalledTimes(1);
      });
    });

    describe('When the Telegram request times out', () => {
      afterEach(() => {
        jest.useRealTimers();
      });

      it('should rethrow the timeout when retry scheduling is disabled', async () => {
        jest.useFakeTimers();
        mockTelegramBotService.sendMessage.mockImplementation(() => new Promise<boolean>(() => undefined));

        const result = service.sendSentryAlert(fakeUserId, alertInfo, 'en', undefined, false);
        const rejection = expect(result).rejects.toThrow('ETIMEDOUT: Telegram notification request timed out after 5000ms');
        await jest.advanceTimersByTimeAsync(11000);

        await rejection;
      });

      it('should abort every in-flight request when its timeout is reached', async () => {
        jest.useFakeTimers();
        const receivedSignals: Array<AbortSignal | undefined> = [];
        mockTelegramBotService.sendMessage.mockImplementation((
          _chatId: string,
          _message: string,
          _options: unknown,
          signal?: AbortSignal
        ) => {
          receivedSignals.push(signal);
          return new Promise<boolean>(() => undefined);
        });

        const result = service.sendSentryAlert(fakeUserId, alertInfo, 'en', undefined, false);
        const rejection = expect(result).rejects.toThrow('ETIMEDOUT: Telegram notification request timed out after 5000ms');
        await jest.advanceTimersByTimeAsync(11000);

        await rejection;
        expect(receivedSignals).toHaveLength(2);
        expect(receivedSignals.every((signal) => signal?.aborted)).toBe(true);
      });
    });
  });

  describe('The immediate retry of an alert send', () => {
    const retryAlertInfo = { vin: 'VIN_RETRY_TEST' };
    const buildNetworkError = (code: string): Error =>
      Object.assign(new Error('request to https://api.telegram.org/bot000000:FAKE/sendMessage failed, reason: '), {
        code,
        errno: code,
        name: 'FetchError',
        type: 'system',
      });

    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    describe('When the first attempt fails with a fast ETIMEDOUT and the second succeeds', () => {
      let pending: Promise<boolean>;

      beforeEach(async () => {
        mockTelegramBotService.sendMessage.mockRejectedValueOnce(buildNetworkError('ETIMEDOUT')).mockResolvedValueOnce(true);

        pending = service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(0);
      });

      afterEach(async () => {
        await jest.advanceTimersByTimeAsync(1000);
        await pending;
      });

      it('should not retry while the connection may still be down', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(1);
      });

      it('should still hold the retry back one millisecond before the delay is over', async () => {
        await jest.advanceTimersByTimeAsync(999);

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(1);
      });

      describe('When the retry delay is over', () => {
        let result: boolean;

        beforeEach(async () => {
          await jest.advanceTimersByTimeAsync(1000);
          result = await pending;
        });

        it('should retry once', () => {
          expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(2);
        });

        it('should send the first attempt over the shared client', () => {
          expect(mockTelegramBotService.sendMessage.mock.calls[0][4]).toBe(false);
        });

        it('should send the retry over a fresh connection', () => {
          expect(mockTelegramBotService.sendMessage.mock.calls[1][4]).toBe(true);
        });

        it('should report the alert as delivered', () => {
          expect(result).toBe(true);
        });

        it('should not schedule a background retry', () => {
          expect(mockRetryManager.addToRetry).not.toHaveBeenCalled();
        });
      });
    });

    describe('When the first attempt hangs on a stale connection until the 5s timeout', () => {
      let result: boolean;
      let warnSpy: jest.SpyInstance;
      let firstSignal: AbortSignal | undefined;

      beforeEach(async () => {
        warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        mockTelegramBotService.sendMessage
          .mockImplementationOnce((_chatId: string, _message: string, _options: unknown, signal?: AbortSignal) => {
            firstSignal = signal;
            return new Promise<boolean>(() => undefined);
          })
          .mockResolvedValueOnce(true);

        const pending = service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(6000);
        result = await pending;
      });

      afterEach(() => {
        warnSpy.mockRestore();
      });

      it('should abort the hung request', () => {
        expect(firstSignal?.aborted).toBe(true);
      });

      it('should retry once over a fresh connection a second after the timeout', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(2);
        expect(mockTelegramBotService.sendMessage.mock.calls[1][4]).toBe(true);
      });

      it('should deliver the alert', () => {
        expect(result).toBe(true);
      });

      it('should warn that the retry may deliver a duplicate', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('(possible duplicate)'));
      });
    });

    describe('When the first attempt fails with an AggregateError from happy eyeballs', () => {
      it('should retry and deliver the alert', async () => {
        mockTelegramBotService.sendMessage
          .mockRejectedValueOnce(new AggregateError([Object.assign(new Error('connect ENETUNREACH'), { code: 'ENETUNREACH' })], ''))
          .mockResolvedValueOnce(true);

        const pending = service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(300);

        await expect(pending).resolves.toBe(true);
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(2);
      });
    });

    describe('When Telegram answers with a 5xx and then succeeds', () => {
      it('should retry and deliver the alert', async () => {
        mockTelegramBotService.sendMessage
          .mockRejectedValueOnce(new TelegramError({ error_code: 502, description: 'Bad Gateway' }))
          .mockResolvedValueOnce(true);

        const pending = service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(300);

        await expect(pending).resolves.toBe(true);
      });
    });

    describe('When every attempt fails with ECONNRESET', () => {
      it('should retry only once on a fresh connection, to bound duplicates', async () => {
        mockTelegramBotService.sendMessage.mockRejectedValue(buildNetworkError('ECONNRESET'));

        const rejection = expect(service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false)).rejects.toThrow('reason:');
        await jest.advanceTimersByTimeAsync(1000);
        await rejection;
        await jest.advanceTimersByTimeAsync(5000);

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(2);
      });
    });

    describe('When EPIPE is followed by a 5xx and then a success', () => {
      it('should use both retries and deliver the alert', async () => {
        mockTelegramBotService.sendMessage
          .mockRejectedValueOnce(buildNetworkError('EPIPE'))
          .mockRejectedValueOnce(new TelegramError({ error_code: 502, description: 'Bad Gateway' }))
          .mockResolvedValueOnce(true);

        const pending = service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(2000);

        await expect(pending).resolves.toBe(true);
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(3);
      });
    });

    describe('When every attempt fails with ECONNREFUSED', () => {
      it('should make the first attempt and two backed-off retries only', async () => {
        mockTelegramBotService.sendMessage.mockRejectedValue(buildNetworkError('ECONNREFUSED'));

        const rejection = expect(service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false)).rejects.toThrow('reason:');
        await jest.advanceTimersByTimeAsync(300);
        await jest.advanceTimersByTimeAsync(1000);
        await rejection;
        await jest.advanceTimersByTimeAsync(5000);

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(3);
      });
    });

    describe('When Telegram rate-limits the request with a short retry_after', () => {
      it('should retry on the shared connection, since a fresh one does not lift a rate limit', async () => {
        mockTelegramBotService.sendMessage
          .mockRejectedValueOnce(new TelegramError({ error_code: 429, description: 'Too Many Requests: retry after 2', parameters: { retry_after: 2 } }))
          .mockResolvedValueOnce(true);

        const pending = service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(2000);
        await pending;

        expect(mockTelegramBotService.sendMessage.mock.calls[1][4]).toBe(false);
      });

      it('should wait for retry_after before retrying', async () => {
        mockTelegramBotService.sendMessage
          .mockRejectedValueOnce(new TelegramError({ error_code: 429, description: 'Too Many Requests: retry after 2', parameters: { retry_after: 2 } }))
          .mockResolvedValueOnce(true);

        const pending = service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(1999);
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(1);

        await jest.advanceTimersByTimeAsync(1);
        await expect(pending).resolves.toBe(true);
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(2);
      });
    });

    describe('When Telegram asks to wait longer than the pacing wait but within the send budget', () => {
      it('should wait out retry_after and retry', async () => {
        mockTelegramBotService.sendMessage
          .mockRejectedValueOnce(new TelegramError({ error_code: 429, description: 'Too Many Requests: retry after 5', parameters: { retry_after: 5 } }))
          .mockResolvedValueOnce(true);

        const pending = service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(5000);

        await expect(pending).resolves.toBe(true);
      });
    });

    describe('When Telegram rate-limits the request beyond the time budget', () => {
      it('should not retry immediately', async () => {
        const rateLimitError = new TelegramError({ error_code: 429, description: 'Too Many Requests: retry after 30', parameters: { retry_after: 30 } });
        mockTelegramBotService.sendMessage.mockRejectedValue(rateLimitError);

        await expect(service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false)).rejects.toThrow(rateLimitError);
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(1);
      });

      it('should leave the retry to the notification sweep instead of the in-memory retry manager', async () => {
        const rateLimitError = new TelegramError({ error_code: 429, description: 'Too Many Requests: retry after 30', parameters: { retry_after: 30 } });
        mockTelegramBotService.sendMessage.mockRejectedValue(rateLimitError);

        await Promise.allSettled([service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false)]);

        expect(mockRetryManager.addToRetry).not.toHaveBeenCalled();
      });
    });

    describe('When Telegram rejects the request with a client error', () => {
      it.each([
        [400, 'Bad Request: message text is empty'],
        [403, 'Forbidden: bot was blocked by the user'],
      ])('should never retry a %i', async (errorCode, description) => {
        const clientError = new TelegramError({ error_code: errorCode, description });
        mockTelegramBotService.sendMessage.mockRejectedValue(clientError);

        await expect(service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false)).rejects.toThrow(clientError);
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(1);
      });
    });

    describe('When both attempts hang until their timeout', () => {
      it('should give up after one retry, within the send budget', async () => {
        mockTelegramBotService.sendMessage.mockImplementation(() => new Promise<boolean>(() => undefined));

        const rejection = expect(service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false)).rejects.toThrow('ETIMEDOUT');
        await jest.advanceTimersByTimeAsync(11000);
        await rejection;
        await jest.advanceTimersByTimeAsync(5000);

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(2);
      });
    });

    describe('When an error arrives too close to the send budget', () => {
      it('should not retry past the budget', async () => {
        mockTelegramBotService.sendMessage
          .mockImplementationOnce(() => new Promise<boolean>((_, reject) => setTimeout(() => reject(buildNetworkError('ECONNRESET')), 4_900)))
          .mockImplementationOnce(() => new Promise<boolean>((_, reject) => setTimeout(() => reject(buildNetworkError('ECONNREFUSED')), 4_900)));

        const rejection = expect(service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false)).rejects.toThrow('reason:');
        await jest.advanceTimersByTimeAsync(10_800);
        await rejection;

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(2);
      });
    });

    describe('When the final failure is left to the caller to report', () => {
      it('should keep the error code on the error it throws', async () => {
        mockTelegramBotService.sendMessage.mockRejectedValue(buildNetworkError('ETIMEDOUT'));

        const rejection = expect(service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false)).rejects.toMatchObject({ code: 'ETIMEDOUT' });
        await jest.advanceTimersByTimeAsync(1000);

        await rejection;
      });

      it('should not log the failure before the caller knows which channels delivered', async () => {
        const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        mockTelegramBotService.sendMessage.mockRejectedValue(buildNetworkError('ETIMEDOUT'));

        const rejection = expect(service.sendSentryAlert(fakeUserId, retryAlertInfo, 'en', undefined, false)).rejects.toThrow('reason:');
        await jest.advanceTimersByTimeAsync(1000);
        await rejection;

        expect(errorSpy).not.toHaveBeenCalledWith(expect.stringContaining('Failed to send'));
        errorSpy.mockRestore();
      });
    });
  });

  describe('The per-chat pacing of Telegram sends', () => {
    const otherUserId = 'user-456';
    const otherChatId = 'chat-456';
    const pacedAlertInfo = { vin: 'VIN_PACING_TEST' };

    beforeEach(() => {
      jest.useFakeTimers();
      mockTelegramBotService.sendMessage.mockResolvedValue(true);
      mockTelegramContextService.getChatIdFromUserId.mockImplementation(async (userId: string) => (userId === otherUserId ? otherChatId : fakeChatId));
    });

    afterEach(() => {
      jest.useRealTimers();
      mockTelegramContextService.getChatIdFromUserId.mockReset();
      mockTelegramContextService.getChatIdFromUserId.mockResolvedValue(fakeChatId);
    });

    describe('When two alerts go to the same chat back to back', () => {
      beforeEach(async () => {
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(0);
      });

      it('should hold the second one back', async () => {
        await jest.advanceTimersByTimeAsync(999);

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(1);
      });

      it('should send the second one a second after the first', async () => {
        await jest.advanceTimersByTimeAsync(1000);

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(2);
      });
    });

    describe('When an alert for another chat comes right behind', () => {
      beforeEach(async () => {
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(otherUserId, pacedAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(0);
      });

      it('should send it without waiting', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(otherChatId, expect.any(String), undefined, expect.any(AbortSignal), false);
      });
    });

    describe('When a send retries after a stalled connection', () => {
      let waitForTurnSpy: jest.SpyInstance;

      beforeEach(async () => {
        waitForTurnSpy = jest.spyOn(TelegramChatThrottle.prototype, 'waitForTurn');
        mockTelegramBotService.sendMessage.mockRejectedValueOnce(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })).mockResolvedValueOnce(true);

        const pending = service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        await jest.advanceTimersByTimeAsync(1000);
        await pending;
      });

      afterEach(() => {
        waitForTurnSpy.mockRestore();
      });

      it('should take a single turn on the chat for the send and its retry', () => {
        expect(waitForTurnSpy).toHaveBeenCalledTimes(1);
      });
    });

    describe('When more alerts go to the same chat than it can take within two seconds', () => {
      let lastAlert: Promise<boolean>;

      beforeEach(async () => {
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        lastAlert = service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void lastAlert.catch(() => undefined);
        await jest.advanceTimersByTimeAsync(3000);
      });

      it('should not send the extra alert to Telegram', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(3);
      });

      it('should fail the extra alert so the notification sweep sends it later', async () => {
        await expect(lastAlert).rejects.toBeInstanceOf(TelegramChatThrottledError);
      });
    });

    describe('When a break-in alert finds the chat busy with three earlier alerts', () => {
      let breakInAlert: Promise<boolean>;

      beforeEach(async () => {
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        breakInAlert = service.sendBreakInAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void breakInAlert.catch(() => undefined);
        await jest.advanceTimersByTimeAsync(3000);
      });

      it('should wait for its turn instead of being left to the notification sweep', async () => {
        await expect(breakInAlert).resolves.toBe(true);
      });

      it('should send it right after the earlier alerts', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(4);
      });
    });

    describe('When an extra alert is refused because the chat is busy', () => {
      let errorSpy: jest.SpyInstance;
      let warnSpy: jest.SpyInstance;

      beforeEach(async () => {
        errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false).catch(() => undefined);
        await jest.advanceTimersByTimeAsync(3000);
      });

      afterEach(() => {
        errorSpy.mockRestore();
        warnSpy.mockRestore();
      });

      it('should not log the refusal as an error', () => {
        expect(errorSpy).not.toHaveBeenCalledWith(expect.stringContaining('TelegramChatThrottledError'));
      });

      it('should log the refusal as a warning', () => {
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[TELEGRAM_CHAT_THROTTLED]'));
      });
    });

    describe('When Telegram asked to leave the chat alone for 30 seconds', () => {
      let nextAlert: Promise<boolean>;

      beforeEach(async () => {
        mockTelegramBotService.sendMessage.mockRejectedValueOnce(
          new TelegramError({ error_code: 429, description: 'Too Many Requests: retry after 30', parameters: { retry_after: 30 } })
        );
        await Promise.allSettled([service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false)]);

        nextAlert = service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void nextAlert.catch(() => undefined);
        await jest.advanceTimersByTimeAsync(0);
      });

      it('should not send the next alert to Telegram', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(1);
      });

      it('should fail the next alert so the notification sweep sends it later', async () => {
        await expect(nextAlert).rejects.toBeInstanceOf(TelegramChatThrottledError);
      });
    });

    describe('When Telegram rate-limits an alert while the next one waits for its turn', () => {
      let nextAlert: Promise<boolean>;

      beforeEach(async () => {
        mockTelegramBotService.sendMessage.mockRejectedValueOnce(
          new TelegramError({ error_code: 429, description: 'Too Many Requests: retry after 5', parameters: { retry_after: 5 } })
        );
        void service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false).catch(() => undefined);
        nextAlert = service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false);
        void nextAlert.catch(() => undefined);
        await jest.advanceTimersByTimeAsync(4_999);
      });

      it('should not send anything to the chat during the hold', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledTimes(1);
      });

      it('should leave the waiting alert to the notification sweep', async () => {
        await expect(nextAlert).rejects.toBeInstanceOf(TelegramChatThrottledError);
      });
    });

    describe('When a counter-measure notice finds the chat busy', () => {
      beforeEach(async () => {
        mockTelegramBotService.sendMessage.mockRejectedValueOnce(
          new TelegramError({ error_code: 429, description: 'Too Many Requests: retry after 30', parameters: { retry_after: 30 } })
        );
        await Promise.allSettled([service.sendSentryAlert(fakeUserId, pacedAlertInfo, 'en', undefined, false)]);

        await service.sendCounterMeasureNotice(fakeUserId, { vin: 'VIN_PACING_TEST' }, 'en', [CounterMeasure.Honk]);
      });

      it('should schedule a retry of the notice', () => {
        expect(mockRetryManager.addToRetry).toHaveBeenCalledWith(
          expect.any(Function),
          expect.any(TelegramChatThrottledError),
          expect.stringContaining(`telegram-counter-measure-${fakeUserId}`)
        );
      });
    });
  });

  describe('The sendCounterMeasureNotice() method', () => {
    const alertInfo = { display_name: 'My Tesla', vin: 'XP7YGCER1TB919128' };
    const counterMeasures = [CounterMeasure.Honk, CounterMeasure.AutoSentry];

    describe('When the user can be reached', () => {
      let result: TelegramDeliveryResult;

      beforeEach(async () => {
        mockTelegramBotService.sendMessage.mockResolvedValue(true);

        result = await service.sendCounterMeasureNotice(fakeUserId, alertInfo, 'en', counterMeasures);
      });

      it('should send the notice to the user chat', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(fakeChatId, expect.stringContaining('RESPONSE TRIGGERED'), undefined, expect.any(AbortSignal), false);
      });

      it('should list the counter-measures that went off', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(
          fakeChatId,
          expect.stringContaining('The horn sounded. Sentry Mode was turned on.'),
          undefined,
          expect.any(AbortSignal),
          false
        );
      });

      it('should report the notice as sent', () => {
        expect(result).toStrictEqual({ isDelivered: true });
      });
    });

    describe('When the user muted notifications', () => {
      let result: TelegramDeliveryResult;

      beforeEach(async () => {
        mockTelegramMuteService.checkIsNotificationMuted.mockResolvedValue(true);

        result = await service.sendCounterMeasureNotice(fakeUserId, alertInfo, 'en', counterMeasures);
      });

      it('should not send anything', () => {
        expect(mockTelegramBotService.sendMessage).not.toHaveBeenCalled();
      });

      it('should report that nothing was sent', () => {
        expect(result).toStrictEqual({ isDelivered: false });
      });
    });

    describe('When the user has no linked chat', () => {
      beforeEach(async () => {
        mockTelegramContextService.getChatIdFromUserId.mockResolvedValue(null);

        await service.sendCounterMeasureNotice(fakeUserId, alertInfo, 'en', counterMeasures);
      });

      it('should not send anything', () => {
        expect(mockTelegramBotService.sendMessage).not.toHaveBeenCalled();
      });
    });

    describe('When the user blocked the bot', () => {
      const blockedBotError = new Error('403: Forbidden: bot was blocked by the user');
      let result: TelegramDeliveryResult;

      beforeEach(async () => {
        mockTelegramBotService.sendMessage.mockRejectedValue(blockedBotError);
        mockTelegramFailureHandler.canHandle.mockReturnValue(true);

        result = await service.sendCounterMeasureNotice(fakeUserId, alertInfo, 'en', counterMeasures);
      });

      it('should route the error to the failure handler', () => {
        expect(mockTelegramFailureHandler.handleFailure).toHaveBeenCalledWith(blockedBotError, fakeUserId);
      });

      it('should report that nothing was sent', () => {
        expect(result).toStrictEqual({ isDelivered: false });
      });
    });

    describe('When Telegram rate-limits the bot', () => {
      let result: TelegramDeliveryResult;

      beforeEach(async () => {
        mockTelegramBotService.sendMessage.mockRejectedValue(new TelegramError({ error_code: 429, description: 'Too Many Requests' }));

        result = await service.sendCounterMeasureNotice(fakeUserId, alertInfo, 'en', counterMeasures);
      });

      it('should schedule a retry', () => {
        expect(mockRetryManager.addToRetry).toHaveBeenCalledWith(
          expect.any(Function),
          expect.any(TelegramError),
          expect.stringContaining(`telegram-counter-measure-${fakeUserId}`)
        );
      });

      it('should report that nothing was sent yet', () => {
        expect(result).toStrictEqual({ isDelivered: false });
      });
    });

    describe('When Telegram rejects the message for good', () => {
      const badRequestError = new TelegramError({ error_code: 400, description: 'Bad Request' });
      let act: () => Promise<boolean>;

      beforeEach(() => {
        mockTelegramBotService.sendMessage.mockRejectedValue(badRequestError);
        act = async () => await service.sendCounterMeasureNotice(fakeUserId, alertInfo, 'en', counterMeasures);
      });

      it('should throw the error', async () => {
        await expect(act()).rejects.toThrow(badRequestError);
      });

      it('should not schedule a retry', async () => {
        await act().catch(() => undefined);

        expect(mockRetryManager.addToRetry).not.toHaveBeenCalled();
      });
    });
  });

  describe('The sendLateSentrySummary() method', () => {
    const summary: LateSentrySummary = {
      claimId: '6f1c2f8e-1b9e-4a55-9a0b-2f7c1d4e8a10',
      detectionCount: 112,
      firstDetectedAt: new Date('2026-12-03T03:08:15.000Z'),
      lastDetectedAt: new Date('2026-12-03T11:21:37.000Z'),
      vin: 'XP7YGCEKXSB596540',
    };

    describe('When the user can be reached', () => {
      let result: TelegramDeliveryResult;

      beforeEach(async () => {
        mockTelegramBotService.sendMessage.mockResolvedValue(true);

        result = await service.sendLateSentrySummary(fakeUserId, summary, 'en', 'My Tesla');
      });

      it('should tell the user the Sentry events reached us late', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(fakeChatId, expect.stringContaining('SENTRY EVENTS RECEIVED LATE'), undefined, expect.any(AbortSignal), false);
      });

      it('should name the vehicle', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(fakeChatId, expect.stringContaining('My Tesla'), undefined, expect.any(AbortSignal), false);
      });

      it('should report the summary as sent', () => {
        expect(result).toStrictEqual({ isDelivered: true });
      });
    });

    describe('When the user muted notifications', () => {
      let result: TelegramDeliveryResult;

      beforeEach(async () => {
        mockTelegramMuteService.checkIsNotificationMuted.mockResolvedValue(true);

        result = await service.sendLateSentrySummary(fakeUserId, summary, 'en', 'My Tesla');
      });

      it('should not send anything', () => {
        expect(mockTelegramBotService.sendMessage).not.toHaveBeenCalled();
      });

      it('should report that nothing was sent', () => {
        expect(result).toStrictEqual({ isDelivered: false });
      });
    });

    describe('When the user has no linked chat', () => {
      let result: TelegramDeliveryResult;

      beforeEach(async () => {
        mockTelegramContextService.getChatIdFromUserId.mockResolvedValue(null);

        result = await service.sendLateSentrySummary(fakeUserId, summary, 'en', 'My Tesla');
      });

      it('should report that nothing was sent', () => {
        expect(result).toStrictEqual({ isDelivered: false });
      });
    });

    describe('When Telegram rate-limits the bot', () => {
      let result: TelegramDeliveryResult;

      beforeEach(async () => {
        mockTelegramBotService.sendMessage.mockRejectedValue(new TelegramError({ error_code: 429, description: 'Too Many Requests' }));

        result = await service.sendLateSentrySummary(fakeUserId, summary, 'en', 'My Tesla');
      });

      it('should schedule a retry', () => {
        expect(mockRetryManager.addToRetry).toHaveBeenCalledWith(
          expect.any(Function),
          expect.any(TelegramError),
          expect.stringContaining(`telegram-late-sentry-summary-${fakeUserId}`)
        );
      });

      it('should report that nothing was sent yet', () => {
        expect(result).toStrictEqual({ isDelivered: false });
      });
    });
  });

  describe('The sendPanicAlert() method', () => {
    const alarmAlertInfo = { display_name: 'My Tesla', vin: 'XP7YGCEKXSB000003' };

    describe('When the alarm alert is sent', () => {
      let result: boolean;

      beforeEach(async () => {
        mockTelegramBotService.sendMessage.mockResolvedValue(true);

        result = await service.sendPanicAlert(fakeUserId, alarmAlertInfo, 'en');
      });

      it('should tell the user the vehicle alarm went off', () => {
        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(fakeChatId, expect.stringContaining('TESLA ALARM TRIGGERED'), undefined, expect.any(AbortSignal), false);
      });

      it('should report the alert as sent', () => {
        expect(result).toBe(true);
      });
    });

    describe('When the user muted notifications', () => {
      beforeEach(async () => {
        mockTelegramMuteService.checkIsNotificationMuted.mockResolvedValue(true);

        await service.sendPanicAlert(fakeUserId, alarmAlertInfo, 'en');
      });

      it('should not send anything, like a break-in alert', () => {
        expect(mockTelegramBotService.sendMessage).not.toHaveBeenCalled();
      });
    });

    describe('When the chat is busy with three earlier alerts', () => {
      let alarmAlert: Promise<boolean>;

      beforeEach(async () => {
        jest.useFakeTimers();
        mockTelegramBotService.sendMessage.mockResolvedValue(true);
        void service.sendSentryAlert(fakeUserId, alarmAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(fakeUserId, alarmAlertInfo, 'en', undefined, false);
        void service.sendSentryAlert(fakeUserId, alarmAlertInfo, 'en', undefined, false);
        alarmAlert = service.sendPanicAlert(fakeUserId, alarmAlertInfo, 'en', undefined, false);
        void alarmAlert.catch(() => undefined);
        await jest.advanceTimersByTimeAsync(3000);
      });

      afterEach(() => {
        jest.useRealTimers();
      });

      it('should wait for its turn like a break-in alert', async () => {
        await expect(alarmAlert).resolves.toBe(true);
      });
    });
  });

  describe('The sendBreakInAlert() method', () => {
    const alertInfo = { vin: 'TEST123456' };

    describe('When the bot UI update fails because the bot is blocked', () => {
      const blockedBotError = new Error('403: Forbidden: bot was blocked by the user');

      let result: boolean;

      beforeEach(async () => {
        mockTelegramBotUpdateService.ensureUserIsUpToDate.mockRejectedValue(blockedBotError);
        mockTelegramFailureHandler.canHandle.mockReturnValue(true);
        mockTelegramFailureHandler.handleFailure.mockResolvedValue(undefined);

        result = await service.sendBreakInAlert(fakeUserId, alertInfo, 'en');
      });

      afterEach(() => {
        mockTelegramBotUpdateService.ensureUserIsUpToDate.mockResolvedValue(undefined);
      });

      it('should route the error to the failure handler', () => {
        expect(mockTelegramFailureHandler.handleFailure).toHaveBeenCalledWith(
          blockedBotError,
          fakeUserId
        );
      });

      it('should return false instead of throwing', () => {
        expect(result).toBe(false);
      });
    });

    describe('When the alert is sent', () => {
      beforeEach(() => {
        mockTelegramBotService.sendMessage.mockResolvedValue(true);
      });

      it('should return true', async () => {
        const result = await service.sendBreakInAlert(fakeUserId, alertInfo, 'en');

        expect(result).toBe(true);
      });
    });

    describe('When the alert is delivered hours after it was detected', () => {
      it('should tell the user that the alert is late', async () => {
        mockTelegramBotService.sendMessage.mockResolvedValue(true);

        await service.sendBreakInAlert(fakeUserId, { ...alertInfo, detectedAt: new Date(Date.now() - 3 * 3_600_000) }, 'en');

        expect(mockTelegramBotService.sendMessage).toHaveBeenCalledWith(
          fakeChatId,
          expect.stringContaining('Delayed alert'),
          undefined,
          expect.any(AbortSignal),
          false
        );
      });
    });
  });
});
