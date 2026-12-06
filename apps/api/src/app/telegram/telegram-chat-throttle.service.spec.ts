import { TelegramChatThrottle } from './telegram-chat-throttle.service';
import { TelegramChatTurn } from './telegram.types';

describe('The TelegramChatThrottle class', () => {
  const fakeChatId = 'chat-123';
  const maxWaitMs = 2_000;
  let throttle: TelegramChatThrottle;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-03T11:27:25.000Z') });
    throttle = new TelegramChatThrottle();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('The waitForTurn() method', () => {
    describe('When the chat has not received a message lately', () => {
      it('should let the message go at once', async () => {
        expect(await throttle.waitForTurn(fakeChatId, maxWaitMs)).toStrictEqual({ isGranted: true, waitMs: 0 });
      });
    });

    describe('When a second message goes to the same chat right after the first', () => {
      let secondTurn: Promise<TelegramChatTurn>;
      let isSecondTurnGranted: boolean;

      beforeEach(async () => {
        isSecondTurnGranted = false;
        await throttle.waitForTurn(fakeChatId, maxWaitMs);
        secondTurn = throttle.waitForTurn(fakeChatId, maxWaitMs);
        void secondTurn.then(() => { isSecondTurnGranted = true; });
      });

      it('should hold it back for almost a second', async () => {
        await jest.advanceTimersByTimeAsync(999);

        expect(isSecondTurnGranted).toBe(false);
      });

      it('should let it go one second after the first', async () => {
        await jest.advanceTimersByTimeAsync(1_000);

        expect(await secondTurn).toStrictEqual({ isGranted: true, waitMs: 1_000 });
      });
    });

    describe('When the first message went to another chat', () => {
      it('should let the message go at once', async () => {
        await throttle.waitForTurn('chat-456', maxWaitMs);

        expect(await throttle.waitForTurn(fakeChatId, maxWaitMs)).toStrictEqual({ isGranted: true, waitMs: 0 });
      });
    });

    describe('When the chat is busy for longer than the message may wait', () => {
      let refusedTurn: TelegramChatTurn;

      beforeEach(async () => {
        void throttle.waitForTurn(fakeChatId, maxWaitMs);
        void throttle.waitForTurn(fakeChatId, maxWaitMs);
        void throttle.waitForTurn(fakeChatId, maxWaitMs);

        refusedTurn = await throttle.waitForTurn(fakeChatId, maxWaitMs);
      });

      it('should refuse the message and say how long the chat is busy', () => {
        expect(refusedTurn).toStrictEqual({ isGranted: false, waitMs: 3_000 });
      });

      it('should not book a turn for the refused message', async () => {
        await jest.advanceTimersByTimeAsync(1_000);

        expect((await Promise.all([throttle.waitForTurn(fakeChatId, maxWaitMs), jest.advanceTimersByTimeAsync(2_000)]))[0]).toStrictEqual({
          isGranted: true,
          waitMs: 2_000,
        });
      });
    });
  });

  describe('The holdChat() method', () => {
    describe('When Telegram asked to wait 30 seconds before writing to the chat again', () => {
      beforeEach(() => {
        throttle.holdChat(fakeChatId, 30_000);
      });

      it('should refuse a message that cannot wait that long', async () => {
        expect(await throttle.waitForTurn(fakeChatId, maxWaitMs)).toStrictEqual({ isGranted: false, waitMs: 30_000 });
      });

      it('should not hold the other chats', async () => {
        expect(await throttle.waitForTurn('chat-456', maxWaitMs)).toStrictEqual({ isGranted: true, waitMs: 0 });
      });
    });

    describe('When Telegram asks for a hold while a message waits for its turn', () => {
      let waitingTurn: Promise<TelegramChatTurn>;
      let isWaitingTurnGranted: boolean;

      beforeEach(async () => {
        isWaitingTurnGranted = false;
        await throttle.waitForTurn(fakeChatId, maxWaitMs);
        waitingTurn = throttle.waitForTurn(fakeChatId, 30_000);
        void waitingTurn.then(() => { isWaitingTurnGranted = true; });
        throttle.holdChat(fakeChatId, 5_000);
      });

      it('should not let it go during the hold', async () => {
        await jest.advanceTimersByTimeAsync(4_999);

        expect(isWaitingTurnGranted).toBe(false);
      });

      it('should let it go once the hold is over', async () => {
        await jest.advanceTimersByTimeAsync(5_000);

        expect(await waitingTurn).toStrictEqual({ isGranted: true, waitMs: 4_000 });
      });
    });

    describe('When several messages wait for their turn during a hold', () => {
      let isSecondTurnGranted: boolean;
      let isThirdTurnGranted: boolean;

      beforeEach(async () => {
        isSecondTurnGranted = false;
        isThirdTurnGranted = false;
        await throttle.waitForTurn(fakeChatId, maxWaitMs);
        void throttle.waitForTurn(fakeChatId, 30_000).then(() => { isSecondTurnGranted = true; });
        void throttle.waitForTurn(fakeChatId, 30_000).then(() => { isThirdTurnGranted = true; });
        throttle.holdChat(fakeChatId, 5_000);
        await jest.advanceTimersByTimeAsync(5_000);
      });

      it('should let the first one go when the hold ends', () => {
        expect(isSecondTurnGranted).toBe(true);
      });

      it('should keep the next one a second behind', async () => {
        expect(isThirdTurnGranted).toBe(false);
      });

      it('should let the next one go a second later', async () => {
        await jest.advanceTimersByTimeAsync(1_000);

        expect(isThirdTurnGranted).toBe(true);
      });
    });

    describe('When the hold outlasts what the waiting message may still wait', () => {
      it('should refuse the message instead of sending it into the hold', async () => {
        await throttle.waitForTurn(fakeChatId, maxWaitMs);
        const waitingTurn = throttle.waitForTurn(fakeChatId, maxWaitMs);
        throttle.holdChat(fakeChatId, 10_000);
        await jest.advanceTimersByTimeAsync(1_000);

        expect(await waitingTurn).toStrictEqual({ isGranted: false, waitMs: 9_000 });
      });
    });

    describe('When the hold ends before the turn already booked', () => {
      it('should keep the later turn', async () => {
        await throttle.waitForTurn(fakeChatId, maxWaitMs);

        throttle.holdChat(fakeChatId, 500);

        expect(await throttle.waitForTurn(fakeChatId, 0)).toStrictEqual({ isGranted: false, waitMs: 1_000 });
      });
    });
  });
});
