import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { TeslaOAuthStateService } from './tesla-oauth-state.service';

jest.mock('crypto');
import * as crypto from 'crypto';
const mockedRandomBytes = crypto.randomBytes as jest.MockedFunction<
  typeof crypto.randomBytes
>;

describe('The TeslaOAuthStateService class', () => {
  let service: TeslaOAuthStateService;

  const mockJwtService = {
    sign: jest.fn(),
    verify: jest.fn(),
  };

  beforeEach(async () => {
    process.env.JWT_OAUTH_STATE_SECRET = 'test-oauth-state-secret';

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TeslaOAuthStateService,
        {
          provide: JwtService,
          useValue: mockJwtService,
        },
      ],
    }).compile();

    await module.init();

    service = module.get<TeslaOAuthStateService>(TeslaOAuthStateService);

    jest.clearAllMocks();

    mockedRandomBytes.mockImplementation((size: number) => {
      return Buffer.alloc(size, 'a');
    });

    mockJwtService.sign.mockReturnValue('fake-state-jwt-token');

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
            TeslaOAuthStateService,
            { provide: JwtService, useValue: mockJwtService },
          ],
        }).compile();

        await expect(module.init()).rejects.toThrow(
          'JWT_OAUTH_STATE_SECRET environment variable is required'
        );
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

  describe('The sign() method', () => {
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
        service.sign('en', 'sentryguard://callback');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'sentryguard://callback',
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.sign('en', 'sentryguard://callback/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'sentryguard://callback/',
          }),
          expect.any(Object)
        );
      });

      it('should reject invalid sentryguard paths', () => {
        mockJwtService.sign.mockClear();
        service.sign('en', 'sentryguard://unexpected');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );
      });

      it('should allow exp:// URLs', () => {
        mockJwtService.sign.mockClear();
        service.sign('en', 'exp://some-bundle-url');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'exp://some-bundle-url',
          }),
          expect.any(Object)
        );
      });

      it('should allow localhost and local network IPs', () => {
        mockJwtService.sign.mockClear();
        service.sign('en', 'http://localhost:3000/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'http://localhost:3000/',
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.sign('en', 'http://127.0.0.1:8081/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'http://127.0.0.1:8081/',
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.sign('en', 'https://192.168.1.15:8081/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'https://192.168.1.15:8081/',
          }),
          expect.any(Object)
        );
      });

      it('should reject external non-local URLs', () => {
        mockJwtService.sign.mockClear();
        service.sign('en', 'https://example.com/callback');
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
        service.sign('en', 'sentryguard://callback');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'sentryguard://callback',
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.sign('en', 'sentryguard://callback/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: 'sentryguard://callback/',
          }),
          expect.any(Object)
        );
      });

      it('should reject exp:// URLs', () => {
        mockJwtService.sign.mockClear();
        service.sign('en', 'exp://some-bundle-url');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );
      });

      it('should reject localhost and local network IPs', () => {
        mockJwtService.sign.mockClear();
        service.sign('en', 'http://localhost:3000/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.sign('en', 'http://127.0.0.1:8081/');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );
      });

      it('should reject any invalid paths', () => {
        mockJwtService.sign.mockClear();
        service.sign('en', 'sentryguard://unexpected');
        expect(mockJwtService.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            mobileRedirectUri: undefined,
          }),
          expect.any(Object)
        );

        mockJwtService.sign.mockClear();
        service.sign('en', 'https://example.com/');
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
