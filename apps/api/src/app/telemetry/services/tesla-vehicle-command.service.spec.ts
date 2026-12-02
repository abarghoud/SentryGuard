import { Logger } from '@nestjs/common';
import * as https from 'https';
import { Test, TestingModule } from '@nestjs/testing';
import { mock, MockProxy } from 'jest-mock-extended';
import { TeslaVehicleCommandService } from './tesla-vehicle-command.service';
import { AccessTokenService } from '../../auth/services/access-token.service';

interface CommandOutcome {
  loggedLine: string;
  result: { success: boolean; message?: string };
}

const teslaApiOf = (target: TeslaVehicleCommandService): { post: jest.Mock } =>
  (target as unknown as { teslaApi: { post: jest.Mock } }).teslaApi;

const loggerOf = (target: TeslaVehicleCommandService): Logger =>
  (target as unknown as { logger: Logger }).logger;

const httpsAgentOptionsOf = (target: TeslaVehicleCommandService): https.AgentOptions =>
  (
    target as unknown as {
      teslaApi: { defaults: { httpsAgent: { options: https.AgentOptions } } };
    }
  ).teslaApi.defaults.httpsAgent.options;

describe('The TeslaVehicleCommandService class', () => {
  const fakeVin = 'TESTVIN1234567890';
  const fakeUserId = 'user-1';

  let service: TeslaVehicleCommandService;
  let mockAccessTokenService: MockProxy<AccessTokenService>;

  const givenAuthorizedUser = () => {
    mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('valid-token');
    mockAccessTokenService.includesVehicleCommandsScope.mockReturnValue(true);
  };

  const runFailingHonk = async (rejection: unknown): Promise<CommandOutcome> => {
    givenAuthorizedUser();
    jest.spyOn(teslaApiOf(service), 'post').mockRejectedValue(rejection);

    let loggedLine = '';
    jest.spyOn(loggerOf(service), 'error').mockImplementation((message: unknown) => {
      loggedLine = String(message);
    });

    const result = await service.honkHorn(fakeVin, fakeUserId);

    return { loggedLine, result };
  };

  beforeEach(async () => {
    process.env.TESLA_API_BASE_URL = 'https://vehicle-command.test:4443';
    process.env.TESLA_PROXY_CA_CERT_BASE64 =
      Buffer.from('-----BEGIN CERTIFICATE-----\nfake\n-----END CERTIFICATE-----\n').toString('base64');

    mockAccessTokenService = mock<AccessTokenService>();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TeslaVehicleCommandService,
        { provide: AccessTokenService, useValue: mockAccessTokenService },
      ],
    }).compile();

    service = module.get<TeslaVehicleCommandService>(TeslaVehicleCommandService);
  });

  afterEach(() => {
    delete process.env.TESLA_API_BASE_URL;
    delete process.env.TESLA_PROXY_CA_CERT_BASE64;
    jest.restoreAllMocks();
  });

  describe('The TLS configuration of the vehicle-command client', () => {
    describe('When a proxy CA certificate is configured', () => {
      it('should verify the proxy certificate', () => {
        expect(httpsAgentOptionsOf(service).rejectUnauthorized).toBe(true);
      });
    });
  });

  describe('The HTTP client timeout', () => {
    it('should bound vehicle commands to the 15 second command timeout', () => {
      const timeout = (
        service as unknown as { teslaApi: { defaults: { timeout: number } } }
      ).teslaApi.defaults.timeout;

      expect(timeout).toBe(15_000);
    });
  });

  describe('The honkHorn() method', () => {
    describe('When no access token is available', () => {
      beforeEach(() => {
        mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue(null);
      });

      it('should report a missing token instead of a missing scope', async () => {
        const result = await service.honkHorn(fakeVin, fakeUserId);

        expect(result).toStrictEqual({ success: false, message: 'No access token available' });
      });
    });

    describe('When access token is available', () => {
      beforeEach(() => {
        givenAuthorizedUser();
        jest.spyOn(teslaApiOf(service), 'post').mockResolvedValue({ data: { response: true } });
      });

      it('should attempt to send honk command', async () => {
        const result = await service.honkHorn(fakeVin, fakeUserId);

        expect(mockAccessTokenService.getAccessTokenForUserId).toHaveBeenCalledWith(fakeUserId);
        expect(result.success).toBe(true);
      });
    });

    describe('When user lacks vehicle_cmds scope', () => {
      beforeEach(() => {
        mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('valid-token');
        mockAccessTokenService.includesVehicleCommandsScope.mockReturnValue(false);
      });

      it('should report the missing scope', async () => {
        const result = await service.honkHorn(fakeVin, fakeUserId);

        expect(result).toStrictEqual({ success: false, message: 'Missing vehicle_cmds scope' });
      });

      it('should check the scope of the token that would be sent', async () => {
        await service.honkHorn(fakeVin, fakeUserId);

        expect(mockAccessTokenService.includesVehicleCommandsScope).toHaveBeenCalledWith('valid-token');
      });
    });

    describe('When the proxy answers with a JSON error payload', () => {
      let outcome: CommandOutcome;

      beforeEach(async () => {
        outcome = await runFailingHonk({
          isAxiosError: true,
          message: 'Request failed with status code 500',
          response: {
            status: 500,
            data: { error: 'context deadline exceeded', error_description: '' },
          },
        });
      });

      it('should log the proxy response body', () => {
        expect(outcome.loggedLine).toContain('"error":"context deadline exceeded"');
      });

      it('should log the HTTP status', () => {
        expect(outcome.loggedLine).toContain('status=500');
      });

      it('should keep the original Axios message', () => {
        expect(outcome.loggedLine).toContain('Request failed with status code 500');
      });

      it('should return the enriched message', () => {
        expect(outcome.result.message).toContain('context deadline exceeded');
      });
    });

    describe('When the proxy answers with a plain text body', () => {
      let outcome: CommandOutcome;

      beforeEach(async () => {
        outcome = await runFailingHonk({
          isAxiosError: true,
          message: 'Request failed with status code 408',
          response: { status: 408, data: 'vehicle is offline or asleep' },
        });
      });

      it('should log the plain text body', () => {
        expect(outcome.loggedLine).toContain('body=vehicle is offline or asleep');
      });
    });

    describe('When the request never reached the proxy', () => {
      let outcome: CommandOutcome;

      beforeEach(async () => {
        outcome = await runFailingHonk({
          isAxiosError: true,
          message: 'connect ECONNREFUSED',
          code: 'ECONNREFUSED',
        });
      });

      it('should log the connection error code', () => {
        expect(outcome.loggedLine).toContain('code=ECONNREFUSED');
      });
    });

    describe('When the proxy answers with an oversized body', () => {
      let outcome: CommandOutcome;

      beforeEach(async () => {
        outcome = await runFailingHonk({
          isAxiosError: true,
          message: 'Request failed with status code 502',
          response: { status: 502, data: 'x'.repeat(5000) },
        });
      });

      it('should truncate the body to keep the log readable', () => {
        expect(outcome.loggedLine.length).toBeLessThan(700);
      });
    });

    describe('When the failure is not an Axios error', () => {
      let outcome: CommandOutcome;

      beforeEach(async () => {
        outcome = await runFailingHonk(new Error('unexpected failure'));
      });

      it('should log the error message unchanged', () => {
        expect(outcome.loggedLine).toContain('unexpected failure');
      });

      it('should not append empty detail separators', () => {
        expect(outcome.loggedLine).not.toContain('|');
      });
    });
  });

  describe('The remoteBoombox() method', () => {
    describe('When access token is available', () => {
      beforeEach(() => {
        givenAuthorizedUser();
        jest.spyOn(teslaApiOf(service), 'post').mockResolvedValue({ data: { response: true } });
      });

      it('should attempt to send remote_boombox command with payload', async () => {
        const result = await service.remoteBoombox(fakeVin, fakeUserId, 1);

        expect(result.success).toBe(true);
        expect(teslaApiOf(service).post).toHaveBeenCalledWith(
          `/api/1/vehicles/${fakeVin}/command/remote_boombox`,
          { sound: 1 },
          expect.any(Object),
        );
      });
    });
  });

  describe('The setSentryMode() method', () => {
    describe('When access token is available', () => {
      beforeEach(() => {
        givenAuthorizedUser();
        jest.spyOn(teslaApiOf(service), 'post').mockResolvedValue({ data: { response: true } });
      });

      it('should attempt to send set_sentry_mode command with payload', async () => {
        const result = await service.setSentryMode(fakeVin, fakeUserId, true);

        expect(result.success).toBe(true);
        expect(teslaApiOf(service).post).toHaveBeenCalledWith(
          `/api/1/vehicles/${fakeVin}/command/set_sentry_mode`,
          { on: true },
          expect.any(Object),
        );
      });
    });

    describe('When user lacks vehicle_cmds scope', () => {
      beforeEach(() => {
        mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('valid-token');
        mockAccessTokenService.includesVehicleCommandsScope.mockReturnValue(false);
      });

      it('should report the missing scope', async () => {
        const result = await service.setSentryMode(fakeVin, fakeUserId, true);

        expect(result).toStrictEqual({ success: false, message: 'Missing vehicle_cmds scope' });
      });

      it('should check the scope of the token that would be sent', async () => {
        await service.setSentryMode(fakeVin, fakeUserId, true);

        expect(mockAccessTokenService.includesVehicleCommandsScope).toHaveBeenCalledWith('valid-token');
      });
    });
  });
});
