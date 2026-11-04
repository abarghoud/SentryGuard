import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException } from '@nestjs/common';
import { TeslaOAuthService } from './tesla-oauth.service';
import { OAuthAuthenticationResult } from '../interfaces/oauth-provider.requirements';
import axios from 'axios';
import { decode } from 'jsonwebtoken';
import { TeslaScopes } from '@sentryguard/beta-domain';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('crypto');
import * as crypto from 'crypto';
const mockedRandomBytes = crypto.randomBytes as jest.MockedFunction<
  typeof crypto.randomBytes
>;

jest.mock('jsonwebtoken');
const mockedDecode = decode as jest.MockedFunction<typeof decode>;

const mockAxiosInstance = {
  get: jest.fn(),
  post: jest.fn(),
};

mockedAxios.create = jest.fn().mockReturnValue(mockAxiosInstance);

describe('The TeslaOAuthService class', () => {
  let service: TeslaOAuthService;

  const mockJwtService = {
    sign: jest.fn(),
    verify: jest.fn(),
  };

  const fakeStateJwt = 'fake-state-jwt-token';

  beforeEach(async () => {
    process.env.TESLA_CLIENT_ID = 'test-client-id';
    process.env.TESLA_CLIENT_SECRET = 'test-client-secret';
    process.env.TESLA_REDIRECT_URI = 'https://test.com/callback';
    process.env.JWT_OAUTH_STATE_SECRET = 'test-oauth-state-secret';
    process.env.TESLA_API_BASE_URL = 'https://vehicle-command.test:4443';
    process.env.TESLA_PROXY_CA_CERT_BASE64 =
      Buffer.from('-----BEGIN CERTIFICATE-----\nfake\n-----END CERTIFICATE-----\n').toString('base64');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TeslaOAuthService,
        {
          provide: JwtService,
          useValue: mockJwtService,
        },
      ],
    }).compile();

    await module.init();

    service = module.get<TeslaOAuthService>(TeslaOAuthService);

    jest.clearAllMocks();
    mockedDecode.mockClear();

    mockedRandomBytes.mockImplementation((size: number) => {
      return Buffer.alloc(size, 'a');
    });

    mockJwtService.sign.mockReturnValue(fakeStateJwt);

    mockJwtService.verify.mockReturnValue({
      type: 'oauth_state',
      userLocale: 'en',
      nonce: 'test-nonce',
      iat: 1609459200,
    });
  });

  describe('The onModuleInit() method', () => {
    describe('When JWT_OAUTH_STATE_SECRET is not defined', () => {
      it('should throw an error', async () => {
        delete process.env.JWT_OAUTH_STATE_SECRET;

        const module = await Test.createTestingModule({
          providers: [
            TeslaOAuthService,
            { provide: JwtService, useValue: mockJwtService },
          ],
        }).compile();

        await expect(module.init()).rejects.toThrow(
          'JWT_OAUTH_STATE_SECRET environment variable is required'
        );
      });
    });
  });

  describe('The generateLoginUrl() method', () => {
    describe('When TESLA_CLIENT_ID is defined', () => {
      let result: { url: string; state: string };

      beforeEach(() => {
        result = service.generateLoginUrl();
      });

      it('should return a URL pointing to Tesla OAuth', () => {
        expect(result.url).toContain(
          'https://auth.tesla.com/oauth2/v3/authorize'
        );
      });

      it('should include the client_id', () => {
        expect(result.url).toContain('client_id=test-client-id');
      });

      it('should include the redirect_uri', () => {
        expect(result.url).toContain(
          'redirect_uri=https%3A%2F%2Ftest.com%2Fcallback'
        );
      });

      it('should include the signed state', () => {
        expect(result.state).toBe(fakeStateJwt);
      });
    });

    describe('When TESLA_CLIENT_ID is not defined', () => {
      beforeEach(() => {
        delete process.env.TESLA_CLIENT_ID;
      });

      it('should throw an error', () => {
        expect(() => service.generateLoginUrl()).toThrow(
          'TESLA_CLIENT_ID not defined'
        );
      });
    });
  });

  describe('The generateScopeChangeUrl() method', () => {
    describe('When called without missing scopes', () => {
      let result: { url: string; state: string };

      beforeEach(() => {
        result = service.generateScopeChangeUrl();
      });

      it('should include prompt_missing_scopes=true', () => {
        expect(result.url).toContain('prompt_missing_scopes=true');
      });

      it('should include the signed state', () => {
        expect(result.state).toBe(fakeStateJwt);
      });

      it('should include only base scopes', () => {
        expect(result.url).toContain(`${TeslaScopes.OPENID}+${TeslaScopes.VEHICLE_DEVICE_DATA}+${TeslaScopes.OFFLINE_ACCESS}+${TeslaScopes.USER_DATA}`);
      });
    });

    describe('When called with missing scopes', () => {
      let result: { url: string; state: string };

      beforeEach(() => {
        result = service.generateScopeChangeUrl('en', [TeslaScopes.VEHICLE_CMDS, 'another_scope']);
      });

      it('should include prompt_missing_scopes=true', () => {
        expect(result.url).toContain('prompt_missing_scopes=true');
      });

      it('should include the missing scopes along with base scopes', () => {
        expect(result.url).toContain(TeslaScopes.OPENID);
        expect(result.url).toContain(TeslaScopes.VEHICLE_DEVICE_DATA);
        expect(result.url).toContain(TeslaScopes.VEHICLE_CMDS);
        expect(result.url).toContain('another_scope');
      });
    });

    describe('When TESLA_CLIENT_ID is not defined', () => {
      beforeEach(() => {
        delete process.env.TESLA_CLIENT_ID;
      });

      it('should throw an error', () => {
        expect(() => service.generateScopeChangeUrl()).toThrow(
          'TESLA_CLIENT_ID not defined'
        );
      });
    });
  });

  describe('The authenticateWithCode() method', () => {
    const validState = 'valid-state';

    describe('When the exchange succeeds with valid scopes and profile', () => {
      const mockTokenResponse = {
        data: {
          access_token: 'test-access-token',
          refresh_token: 'test-refresh-token',
          expires_in: 3600,
        },
      };

      const mockProfile = {
        email: 'test@tesla.com',
        full_name: 'Test User',
      };

      let result: OAuthAuthenticationResult;

      beforeEach(async () => {
        mockedAxios.post.mockResolvedValueOnce(mockTokenResponse);
        mockedDecode.mockReturnValueOnce({
          scp: [
            TeslaScopes.OPENID,
            TeslaScopes.VEHICLE_DEVICE_DATA,
            TeslaScopes.VEHICLE_CMDS,
            TeslaScopes.OFFLINE_ACCESS,
            TeslaScopes.USER_DATA,
          ],
        });
        mockAxiosInstance.get.mockResolvedValueOnce({
          data: { response: mockProfile },
        });

        result = await service.authenticateWithCode('test-code', validState);
      });

      it('should return the tokens', () => {
        expect(result.tokens.access_token).toBe('test-access-token');
        expect(result.tokens.refresh_token).toBe('test-refresh-token');
      });

      it('should return the user profile', () => {
        expect(result.profile).toEqual(mockProfile);
      });

      it('should return the userLocale', () => {
        expect(result.userLocale).toBe('en');
      });

      it('should verify the state signature with HS256 only', () => {
        expect(mockJwtService.verify).toHaveBeenCalledWith(validState, {
          algorithms: ['HS256'],
          secret: 'test-oauth-state-secret',
        });
      });

      it('should call the Tesla token endpoint', () => {
        expect(mockedAxios.post).toHaveBeenCalledWith(
          'https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token',
          expect.any(URLSearchParams),
          expect.objectContaining({
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
            },
          })
        );
      });
    });

    describe('When the profile fetch fails', () => {
      let act: () => Promise<OAuthAuthenticationResult>;

      beforeEach(() => {
        mockedAxios.post.mockResolvedValueOnce({
          data: {
            access_token: 'test-access-token',
            refresh_token: 'test-refresh-token',
            expires_in: 3600,
          },
        });
        mockedDecode.mockReturnValueOnce({
          scp: [
            TeslaScopes.OPENID,
            TeslaScopes.VEHICLE_DEVICE_DATA,
            TeslaScopes.VEHICLE_CMDS,
            TeslaScopes.OFFLINE_ACCESS,
            TeslaScopes.USER_DATA,
          ],
        });
        mockAxiosInstance.get.mockRejectedValueOnce(
          new Error('Profile API Error')
        );

        act = () => service.authenticateWithCode('test-code', validState);
      });

      it('should throw an error', async () => {
        await expect(act()).rejects.toThrow('Unable to retrieve user profile');
      });
    });

    describe('When credentials are not defined', () => {
      beforeEach(() => {
        delete process.env.TESLA_CLIENT_SECRET;
      });

      it('should throw an error', async () => {
        await expect(
          service.authenticateWithCode('test-code', validState)
        ).rejects.toThrow(
          'TESLA_CLIENT_ID or TESLA_CLIENT_SECRET not defined'
        );
      });
    });

    describe('When JWT scopes are missing', () => {
      beforeEach(() => {
        mockedAxios.post.mockResolvedValueOnce({
          data: {
            access_token: 'test-access-token',
            refresh_token: 'test-refresh-token',
            expires_in: 3600,
          },
        });
        mockedDecode.mockReturnValueOnce({
          scp: [TeslaScopes.OPENID],
        });
      });

      it('should throw MissingPermissionsException', async () => {
        await expect(
          service.authenticateWithCode('test-code', validState)
        ).rejects.toThrow(
          `Missing required permissions: ${TeslaScopes.VEHICLE_DEVICE_DATA}, ${TeslaScopes.OFFLINE_ACCESS}, ${TeslaScopes.USER_DATA}`
        );
      });
    });

    describe('When the decoded token is null', () => {
      beforeEach(() => {
        mockedAxios.post.mockResolvedValueOnce({
          data: {
            access_token: 'invalid-token',
            refresh_token: 'test-refresh-token',
            expires_in: 3600,
          },
        });
        mockedDecode.mockReturnValueOnce(null);
      });

      it('should throw UnauthorizedException', async () => {
        await expect(
          service.authenticateWithCode('test-code', validState)
        ).rejects.toThrow('Invalid JWT token: missing scopes');
      });
    });

    describe('When the state type is invalid', () => {
      beforeEach(() => {
        mockJwtService.verify.mockReturnValueOnce({
          type: 'invalid_type',
          userLocale: 'en',
        });
      });

      it('should throw UnauthorizedException', async () => {
        await expect(
          service.authenticateWithCode('test-code', 'invalid-state')
        ).rejects.toThrow(UnauthorizedException);
      });
    });

    describe('When the state JWT verification throws', () => {
      beforeEach(() => {
        mockJwtService.verify.mockImplementationOnce(() => {
          throw new Error('Invalid JWT');
        });
      });

      it('should throw UnauthorizedException', async () => {
        await expect(
          service.authenticateWithCode('test-code', 'expired-state')
        ).rejects.toThrow(UnauthorizedException);
      });
    });
  });

  describe('The findMobileRedirectUri() method', () => {
    const mobileState = 'mobile-state';

    describe('When the state carries an allowed mobile redirect URI', () => {
      let result: string | undefined;

      beforeEach(() => {
        mockJwtService.verify.mockReturnValueOnce({
          mobileRedirectUri: 'sentryguard://callback',
          type: 'oauth_state',
          userLocale: 'en',
          nonce: 'test-nonce',
        });

        result = service.findMobileRedirectUri(mobileState);
      });

      it('should return the mobile redirect URI', () => {
        expect(result).toBe('sentryguard://callback');
      });

      it('should verify the HS256 state signature while accepting an expired state', () => {
        expect(mockJwtService.verify).toHaveBeenCalledWith(mobileState, {
          algorithms: ['HS256'],
          ignoreExpiration: true,
          secret: 'test-oauth-state-secret',
        });
      });
    });

    describe('When the state comes from the webapp', () => {
      it('should return undefined', () => {
        expect(service.findMobileRedirectUri(mobileState)).toBeUndefined();
      });
    });

    describe('When the state carries a redirect URI that is not allowed', () => {
      const originalEnv = process.env.NODE_ENV;

      beforeEach(() => {
        process.env.NODE_ENV = 'production';
        mockJwtService.verify.mockReturnValueOnce({
          mobileRedirectUri: 'https://example.com/callback',
          type: 'oauth_state',
          userLocale: 'en',
          nonce: 'test-nonce',
        });
      });

      afterEach(() => {
        process.env.NODE_ENV = originalEnv;
      });

      it('should return undefined', () => {
        expect(service.findMobileRedirectUri(mobileState)).toBeUndefined();
      });
    });

    describe('When the token is not an OAuth state', () => {
      beforeEach(() => {
        mockJwtService.verify.mockReturnValueOnce({
          mobileRedirectUri: 'sentryguard://callback',
          type: 'session',
        });
      });

      it('should return undefined', () => {
        expect(service.findMobileRedirectUri(mobileState)).toBeUndefined();
      });
    });

    describe('When the state signature is invalid', () => {
      beforeEach(() => {
        mockJwtService.verify.mockImplementationOnce(() => {
          throw new Error('invalid signature');
        });
      });

      it('should return undefined', () => {
        expect(service.findMobileRedirectUri('forged-state')).toBeUndefined();
      });
    });
  });

  describe('The resolveMobileRedirectUri() logic', () => {
    const originalEnv = process.env.NODE_ENV;

    afterEach(() => {
      process.env.NODE_ENV = originalEnv;
    });

    describe('When NODE_ENV is development', () => {
      beforeEach(() => {
        process.env.NODE_ENV = 'development';
      });

      it('should allow exact sentryguard://callback and sentryguard://callback/', () => {
        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'sentryguard://callback');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'sentryguard://callback',
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'sentryguard://callback/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'sentryguard://callback/',
          }),
          expect.any(Object)
        );
      });

      it('should reject invalid sentryguard paths', () => {
        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'sentryguard://unexpected');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );
      });

      it('should allow exp:// URLs', () => {
        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'exp://some-bundle-url');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'exp://some-bundle-url',
          }),
          expect.any(Object)
        );
      });

      it('should allow localhost and local network IPs', () => {
        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'http://localhost:3000/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'http://localhost:3000/',
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'http://127.0.0.1:8081/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'http://127.0.0.1:8081/',
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'https://192.168.1.15:8081/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'https://192.168.1.15:8081/',
          }),
          expect.any(Object)
        );
      });

      it('should reject external non-local URLs', () => {
        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'https://example.com/callback');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );
      });
    });

    describe('When NODE_ENV is production', () => {
      beforeEach(() => {
        process.env.NODE_ENV = 'production';
      });

      it('should allow exact sentryguard://callback and sentryguard://callback/', () => {
        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'sentryguard://callback');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'sentryguard://callback',
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'sentryguard://callback/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'sentryguard://callback/',
          }),
          expect.any(Object)
        );
      });

      it('should reject exp:// URLs', () => {
        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'exp://some-bundle-url');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );
      });

      it('should reject localhost and local network IPs', () => {
        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'http://localhost:3000/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'http://127.0.0.1:8081/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );
      });

      it('should reject any invalid paths', () => {
        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'sentryguard://unexpected');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.generateLoginUrl('en', 'https://example.com/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );
      });
    });
  });
});