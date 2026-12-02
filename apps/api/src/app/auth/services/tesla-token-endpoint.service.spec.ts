import axios from 'axios';
import { TeslaTokenEndpointService } from './tesla-token-endpoint.service';
import { TeslaTokenRejectedError } from '../errors/tesla-token-rejected.error';
import { TeslaTokenResponse } from '../interfaces/tesla-token-endpoint.requirements';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('The TeslaTokenEndpointService class', () => {
  const originalEnv = process.env;
  const fakeRefreshToken = 'refresh-token';
  const fakeTokens: TeslaTokenResponse = {
    access_token: 'new-access-token',
    expires_in: 3600,
    refresh_token: 'new-refresh-token',
  };

  let service: TeslaTokenEndpointService;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv, TESLA_CLIENT_ID: 'test-client-id' };
    service = new TeslaTokenEndpointService();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('The requestTokenRefresh() method', () => {
    describe('When Tesla returns new tokens', () => {
      let result: TeslaTokenResponse;

      beforeEach(async () => {
        mockedAxios.post.mockResolvedValue({ data: fakeTokens });

        result = await service.requestTokenRefresh(fakeRefreshToken);
      });

      it('should return the new tokens', () => {
        expect(result).toStrictEqual(fakeTokens);
      });

      it('should call the Tesla token endpoint', () => {
        expect(mockedAxios.post).toHaveBeenCalledWith(
          'https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token',
          expect.any(URLSearchParams),
          expect.objectContaining({ headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
        );
      });

      it('should send the refresh token grant', () => {
        const form = mockedAxios.post.mock.calls[0][1] as URLSearchParams;

        expect(form.toString()).toBe('grant_type=refresh_token&client_id=test-client-id&refresh_token=refresh-token');
      });

      it('should bound the request to 30 seconds', () => {
        expect(mockedAxios.post).toHaveBeenCalledWith(
          expect.any(String),
          expect.any(URLSearchParams),
          expect.objectContaining({ timeout: 30_000 })
        );
      });
    });

    describe('When Tesla answers 401', () => {
      beforeEach(() => {
        mockedAxios.post.mockRejectedValue({ response: { status: 401, data: { error: 'login_required' } } });
      });

      it('should report a rejected refresh token', async () => {
        await expect(service.requestTokenRefresh(fakeRefreshToken)).rejects.toBeInstanceOf(TeslaTokenRejectedError);
      });
    });

    describe('When Tesla answers 400 invalid_grant', () => {
      beforeEach(() => {
        mockedAxios.post.mockRejectedValue({ response: { status: 400, data: { error: 'invalid_grant' } } });
      });

      it('should report a rejected refresh token', async () => {
        await expect(service.requestTokenRefresh(fakeRefreshToken)).rejects.toBeInstanceOf(TeslaTokenRejectedError);
      });
    });

    describe('When Tesla answers 400 for another reason', () => {
      const badRequest = { response: { status: 400, data: { error: 'bad_request' } } };

      beforeEach(() => {
        mockedAxios.post.mockRejectedValue(badRequest);
      });

      it('should pass the error through', async () => {
        await expect(service.requestTokenRefresh(fakeRefreshToken)).rejects.toBe(badRequest);
      });
    });

    describe('When Tesla answers 5xx', () => {
      const serverError = { response: { status: 500, data: { error: 'server_error' } } };

      beforeEach(() => {
        mockedAxios.post.mockRejectedValue(serverError);
      });

      it('should pass the error through', async () => {
        await expect(service.requestTokenRefresh(fakeRefreshToken)).rejects.toBe(serverError);
      });
    });

    describe('When the request times out', () => {
      const timeoutError = new Error('timeout of 30000ms exceeded');

      beforeEach(() => {
        mockedAxios.post.mockRejectedValue(timeoutError);
      });

      it('should pass the error through', async () => {
        await expect(service.requestTokenRefresh(fakeRefreshToken)).rejects.toBe(timeoutError);
      });
    });

    describe('When TESLA_CLIENT_ID is not defined', () => {
      beforeEach(() => {
        delete process.env.TESLA_CLIENT_ID;
      });

      it('should fail without calling Tesla', async () => {
        await expect(service.requestTokenRefresh(fakeRefreshToken)).rejects.toThrow('TESLA_CLIENT_ID not defined');
      });
    });
  });
});
