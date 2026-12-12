import { Logger } from '@nestjs/common';
import { mock, MockProxy } from 'jest-mock-extended';
import { TelegramError } from 'telegraf';

import { RetryManager } from '../shared/retry-manager.service';
import type { ITelegramFailureHandler } from './interfaces/telegram-failure-handler.interface';
import { TelegramChatThrottledError } from './telegram-chat-throttled.error';
import { telegramMessageKinds } from './telegram-message-kind.config';
import { TelegramSendFailurePolicy } from './telegram-send-failure-policy.service';
import { TelegramSendFailureContext } from './telegram.types';

describe('The TelegramSendFailurePolicy class', () => {
  const fakeUserId = 'user-123';
  let failureHandler: MockProxy<ITelegramFailureHandler>;
  let retryManager: MockProxy<RetryManager>;
  let retrySend: jest.Mock;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let policy: TelegramSendFailurePolicy;

  const buildContext = (shouldScheduleRetry: boolean): TelegramSendFailureContext => ({
    kind: telegramMessageKinds.sentryAlert,
    retrySend,
    shouldScheduleRetry,
    userId: fakeUserId,
  });

  beforeEach(() => {
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    failureHandler = mock<ITelegramFailureHandler>();
    failureHandler.canHandle.mockReturnValue(false);
    retryManager = mock<RetryManager>();
    retrySend = jest.fn().mockResolvedValue(true);
    policy = new TelegramSendFailurePolicy(failureHandler, retryManager);
  });

  afterEach(() => {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  describe('The handle() method', () => {
    describe('When the user blocked the bot', () => {
      const blockedBotError = new Error('403: Forbidden: bot was blocked by the user');

      beforeEach(async () => {
        failureHandler.canHandle.mockReturnValue(true);

        await policy.handle(blockedBotError, buildContext(true));
      });

      it('should hand the error to the blocked-bot handler', () => {
        expect(failureHandler.handleFailure).toHaveBeenCalledWith(blockedBotError, fakeUserId);
      });

      it('should not schedule a retry', () => {
        expect(retryManager.addToRetry).not.toHaveBeenCalled();
      });
    });

    describe('When Telegram rate-limits the send and a retry may be scheduled', () => {
      const rateLimitError = new TelegramError({ error_code: 429, description: 'Too Many Requests' });

      beforeEach(async () => {
        await policy.handle(rateLimitError, buildContext(true));
      });

      it('should schedule a retry named after the kind of message and the user', () => {
        expect(retryManager.addToRetry).toHaveBeenCalledWith(expect.any(Function), rateLimitError, expect.stringMatching(/^telegram-alert-user-123-\d+$/));
      });

      it('should send the message again when the retry runs', async () => {
        await retryManager.addToRetry.mock.calls[0][0]();

        expect(retrySend).toHaveBeenCalledTimes(1);
      });
    });

    describe('When the network failed and a retry may be scheduled', () => {
      it('should schedule a retry', async () => {
        await policy.handle(new Error('request failed, reason: ECONNRESET'), buildContext(true));

        expect(retryManager.addToRetry).toHaveBeenCalledTimes(1);
      });
    });

    describe('When the chat is throttled and a retry may be scheduled', () => {
      it('should schedule a retry', async () => {
        await policy.handle(new TelegramChatThrottledError('chat-1', 3000), buildContext(true));

        expect(retryManager.addToRetry).toHaveBeenCalledTimes(1);
      });
    });

    describe('When Telegram rate-limits the send but the caller keeps the retry', () => {
      const rateLimitError = new TelegramError({ error_code: 429, description: 'Too Many Requests' });
      let act: () => Promise<void>;

      beforeEach(() => {
        act = () => policy.handle(rateLimitError, buildContext(false));
      });

      it('should give the error back to the caller', async () => {
        await expect(act()).rejects.toThrow(rateLimitError);
      });

      it('should not schedule a retry', async () => {
        await Promise.allSettled([act()]);

        expect(retryManager.addToRetry).not.toHaveBeenCalled();
      });
    });

    describe('When the chat is throttled but the caller keeps the retry', () => {
      beforeEach(async () => {
        await Promise.allSettled([policy.handle(new TelegramChatThrottledError('chat-1', 3000), buildContext(false))]);
      });

      it('should leave the report of the deferral to the caller', () => {
        expect(warnSpy).not.toHaveBeenCalled();
      });

      it('should not log it as an error', () => {
        expect(errorSpy).not.toHaveBeenCalled();
      });
    });

    describe('When the network failed but the caller keeps the retry', () => {
      const networkError = new Error('request failed, reason: ECONNRESET');
      let act: () => Promise<void>;

      beforeEach(() => {
        act = () => policy.handle(networkError, buildContext(false));
      });

      it('should give the error back to the caller', async () => {
        await expect(act()).rejects.toThrow(networkError);
      });

      it('should leave the choice of the log level to the caller', async () => {
        await Promise.allSettled([act()]);

        expect(errorSpy).not.toHaveBeenCalled();
      });
    });

    describe('When Telegram rejects the message for good but the caller keeps the retry', () => {
      it('should leave the report of the failure to the caller', async () => {
        await Promise.allSettled([policy.handle(new TelegramError({ error_code: 400, description: 'Bad Request' }), buildContext(false))]);

        expect(errorSpy).not.toHaveBeenCalled();
      });
    });

    describe('When Telegram rejects the message for good', () => {
      const badRequestError = new TelegramError({ error_code: 400, description: 'Bad Request' });
      let act: () => Promise<void>;

      beforeEach(() => {
        act = () => policy.handle(badRequestError, buildContext(true));
      });

      it('should give the error back to the caller', async () => {
        await expect(act()).rejects.toThrow(badRequestError);
      });

      it('should log the failure as an error', async () => {
        await Promise.allSettled([act()]);

        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to send sentry alert to user: user-123'));
      });
    });
  });

  describe('The onModuleDestroy() method', () => {
    it('should stop the retry manager', () => {
      policy.onModuleDestroy();

      expect(retryManager.stop).toHaveBeenCalledTimes(1);
    });
  });
});
