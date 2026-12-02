import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull, And, Or, MoreThan, LessThanOrEqual, DataSource } from 'typeorm';
import {
  TeslaTokenRefreshService,
  RefreshResult,
} from './tesla-token-refresh.service';
import { User } from '../../../entities/user.entity';
import { MailingService } from '../../mailing/services/mailing.service';
import { mock, MockProxy } from 'jest-mock-extended';
import { TeslaTokenRejectedError } from '../errors/tesla-token-rejected.error';
import {
  teslaTokenEndpointRequirementsSymbol,
  TeslaTokenEndpointRequirements,
} from '../interfaces/tesla-token-endpoint.requirements';

jest.mock('../../../common/utils/crypto.util');
import { encrypt, decrypt } from '../../../common/utils/crypto.util';
const mockedEncrypt = encrypt as jest.MockedFunction<typeof encrypt>;
const mockedDecrypt = decrypt as jest.MockedFunction<typeof decrypt>;

const mockEntityManager = {
  findOne: jest.fn(),
  update: jest.fn(),
};

const mockDataSource = {
  transaction: jest.fn((cb) => cb(mockEntityManager)),
};

const mockUserRepository = {
  find: jest.fn(),
  findOne: jest.fn(),
  update: jest.fn(),
  createQueryBuilder: jest.fn(),
};

describe('The TeslaTokenRefreshService class', () => {
  let service: TeslaTokenRefreshService;
  let mockMailingService: MockProxy<MailingService>;
  let mockTeslaTokenEndpoint: MockProxy<TeslaTokenEndpointRequirements>;
  const originalEnv = process.env;

  const fakeUserId = 'user-123';
  const fakeDecryptedRefreshToken = 'decrypted-refresh-token';
  const fakeEncryptedAccessToken = 'encrypted-access-token';

  const fakeTeslaResponse = {
    access_token: 'new-access-token',
    expires_in: 3600,
    refresh_token: 'new-refresh-token',
  };

  const fakeUser = {
    userId: fakeUserId,
    email: 'test@example.com',
    token_revoked_at: undefined,
    refresh_token: 'encrypted-token',
    refresh_token_expires_at: null,
    refresh_token_updated_at: null,
    preferred_language: 'en',
  } as User;

  beforeEach(async () => {
    process.env = {
      ...originalEnv,
      ZEPTOMAIL_TEMPLATE_TOKEN_REVOKED_EN: 'revocation-en-template',
      WEBAPP_URL: 'https://sentryguard.test',
    };

    mockMailingService = mock<MailingService>();
    mockMailingService.sendTeslaDisconnectedEmail.mockResolvedValue(undefined);
    mockTeslaTokenEndpoint = mock<TeslaTokenEndpointRequirements>();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TeslaTokenRefreshService,
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
        {
          provide: MailingService,
          useValue: mockMailingService,
        },
        {
          provide: teslaTokenEndpointRequirementsSymbol,
          useValue: mockTeslaTokenEndpoint,
        },
      ],
    }).compile();

    service = module.get<TeslaTokenRefreshService>(TeslaTokenRefreshService);

    jest.clearAllMocks();

    mockDataSource.transaction.mockImplementation((cb) => cb(mockEntityManager));

    process.env.TESLA_CLIENT_ID = 'test-client-id';

    mockedDecrypt.mockReturnValue(fakeDecryptedRefreshToken);
    mockedEncrypt.mockReturnValue(fakeEncryptedAccessToken);
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('The findUsersWithExpiringRefreshTokens() method', () => {
    describe('When there are users with expiring refresh tokens', () => {
      const fakeUsers = [{ userId: 'user-1' } as User];

      beforeEach(() => {
        mockUserRepository.find.mockResolvedValue(fakeUsers);
      });

      it('should return the matching users', async () => {
        const result = await service.findUsersWithExpiringRefreshTokens();

        expect(result).toStrictEqual(fakeUsers);
      });

      it('should select only userId', async () => {
        await service.findUsersWithExpiringRefreshTokens();

        expect(mockUserRepository.find).toHaveBeenCalledWith(
          expect.objectContaining({
            select: { userId: true },
          })
        );
      });

      it('should filter out revoked users', async () => {
        await service.findUsersWithExpiringRefreshTokens();

        expect(mockUserRepository.find).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              token_revoked_at: IsNull(),
            }),
          })
        );
      });
    });

    describe('When there are users with a null refresh_token_expires_at', () => {
      const fakeUsers = [{ userId: 'user-1' } as User];

      beforeEach(() => {
        mockUserRepository.find.mockResolvedValue(fakeUsers);
      });

      it('should include them to handle legacy users', async () => {
        await service.findUsersWithExpiringRefreshTokens();

        const callArgs = mockUserRepository.find.mock.calls[0][0];
        const refreshTokenCondition = callArgs.where.refresh_token_expires_at;

        expect(refreshTokenCondition).toEqual(
          Or(And(MoreThan(expect.any(Date)), LessThanOrEqual(expect.any(Date))), IsNull())
        );
      });
    });

    describe('When there are no users with expiring refresh tokens', () => {
      beforeEach(() => {
        mockUserRepository.find.mockResolvedValue([]);
      });

      it('should return an empty array', async () => {
        const result = await service.findUsersWithExpiringRefreshTokens();

        expect(result).toStrictEqual([]);
      });
    });
  });

  describe('The refreshTokenForUser() method', () => {
    describe('When user is not found', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        mockEntityManager.findOne.mockResolvedValue(null);

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should return TransientFailure', () => {
        expect(result).toBe(RefreshResult.TransientFailure);
      });

      it('should lock the user row without blocking rows that reference it', () => {
        expect(mockEntityManager.findOne).toHaveBeenCalledWith(
          User,
          {
            where: { userId: fakeUserId },
            lock: { mode: 'for_no_key_update' },
          }
        );
      });
    });

    describe('When user tokens are revoked', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        mockEntityManager.findOne.mockResolvedValue({
          ...fakeUser,
          token_revoked_at: new Date(),
        });

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should return AuthenticationExpired', () => {
        expect(result).toBe(RefreshResult.AuthenticationExpired);
      });
    });

    describe('When refresh token is expired', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        const pastDate = new Date();
        pastDate.setDate(pastDate.getDate() - 1);

        mockEntityManager.findOne.mockResolvedValue({
          ...fakeUser,
          refresh_token_expires_at: pastDate,
        });

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should return AuthenticationExpired', () => {
        expect(result).toBe(RefreshResult.AuthenticationExpired);
      });
    });

    describe('When refresh token decryption fails', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        mockEntityManager.findOne.mockResolvedValue(fakeUser);

        mockedDecrypt.mockImplementation(() => {
          throw new Error('Decryption failed');
        });

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should return TransientFailure', () => {
        expect(result).toBe(RefreshResult.TransientFailure);
      });
    });

    describe('When Tesla rejects the refresh token', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        mockEntityManager.findOne.mockResolvedValue(fakeUser);

        mockTeslaTokenEndpoint.requestTokenRefresh.mockRejectedValue(new TeslaTokenRejectedError());
        mockEntityManager.update.mockResolvedValue({ affected: 1 });

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should return AuthenticationExpired', () => {
        expect(result).toBe(RefreshResult.AuthenticationExpired);
      });

      it('should invalidate user tokens including JWT data via transaction manager', () => {
        expect(mockEntityManager.update).toHaveBeenCalledWith(
          User,
          { userId: fakeUserId },
          {
            token_revoked_at: expect.any(Date),
          }
        );
      });

      it('should send connection lost email template', () => {
        expect(mockMailingService.sendTeslaDisconnectedEmail).toHaveBeenCalledWith(
          fakeUser.email,
          fakeUser.preferred_language,
          {
            name: '',
          }
        );
      });
    });

    describe('When Tesla rejects the refresh token and the transaction commits', () => {
      let events: string[];

      beforeEach(async () => {
        events = [];
        mockEntityManager.findOne.mockResolvedValue(fakeUser);
        mockEntityManager.update.mockResolvedValue({ affected: 1 });
        mockTeslaTokenEndpoint.requestTokenRefresh.mockRejectedValue(new TeslaTokenRejectedError());
        mockDataSource.transaction.mockImplementation(async (cb) => {
          const outcome = await cb(mockEntityManager);
          events.push('commit');
          return outcome;
        });
        mockMailingService.sendTeslaDisconnectedEmail.mockImplementation(async () => {
          events.push('email');
        });

        await service.refreshTokenForUser(fakeUserId);
      });

      it('should send the connection lost email only after the commit', () => {
        expect(events).toStrictEqual(['commit', 'email']);
      });
    });

    describe('When Tesla rejects the refresh token and the transaction fails to commit', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        mockEntityManager.findOne.mockResolvedValue(fakeUser);
        mockEntityManager.update.mockResolvedValue({ affected: 1 });
        mockTeslaTokenEndpoint.requestTokenRefresh.mockRejectedValue(new TeslaTokenRejectedError());
        mockDataSource.transaction.mockImplementation(async (cb) => {
          await cb(mockEntityManager);
          throw new Error('commit failed');
        });

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should return TransientFailure', () => {
        expect(result).toBe(RefreshResult.TransientFailure);
      });

      it('should not send the connection lost email', () => {
        expect(mockMailingService.sendTeslaDisconnectedEmail).not.toHaveBeenCalled();
      });
    });

    describe('When the connection lost email cannot be sent', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        mockEntityManager.findOne.mockResolvedValue(fakeUser);
        mockEntityManager.update.mockResolvedValue({ affected: 1 });
        mockTeslaTokenEndpoint.requestTokenRefresh.mockRejectedValue(new TeslaTokenRejectedError());
        mockMailingService.sendTeslaDisconnectedEmail.mockRejectedValue(new Error('Zeptomail down'));

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should still return AuthenticationExpired', () => {
        expect(result).toBe(RefreshResult.AuthenticationExpired);
      });
    });

    describe('When Tesla fails for another reason', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        mockEntityManager.findOne.mockResolvedValue(fakeUser);

        mockTeslaTokenEndpoint.requestTokenRefresh.mockRejectedValue(new Error('Request failed with status code 500'));

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should return TransientFailure', () => {
        expect(result).toBe(RefreshResult.TransientFailure);
      });

      it('should not invalidate user tokens', () => {
        expect(mockEntityManager.update).not.toHaveBeenCalled();
      });
    });

    describe('When the Tesla call times out', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        mockEntityManager.findOne.mockResolvedValue(fakeUser);

        mockTeslaTokenEndpoint.requestTokenRefresh.mockRejectedValue(new Error('timeout of 30000ms exceeded'));

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should return TransientFailure', () => {
        expect(result).toBe(RefreshResult.TransientFailure);
      });
    });

    describe('When refresh succeeds', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        mockEntityManager.findOne.mockResolvedValue(fakeUser);
        mockTeslaTokenEndpoint.requestTokenRefresh.mockResolvedValue(fakeTeslaResponse);
        mockEntityManager.update.mockResolvedValue({ affected: 1 });

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should return Success', () => {
        expect(result).toBe(RefreshResult.Success);
      });

      it('should ask Tesla to refresh the decrypted refresh token', () => {
        expect(mockTeslaTokenEndpoint.requestTokenRefresh).toHaveBeenCalledWith(fakeDecryptedRefreshToken);
      });

      it('should encrypt the new tokens', () => {
        expect(mockedEncrypt).toHaveBeenCalledWith('new-access-token');
        expect(mockedEncrypt).toHaveBeenCalledWith('new-refresh-token');
      });

      it('should persist refreshed tokens via transaction manager', () => {
        expect(mockEntityManager.update).toHaveBeenCalledWith(
          User,
          { userId: fakeUserId },
          expect.objectContaining({
            access_token: fakeEncryptedAccessToken,
            refresh_token: fakeEncryptedAccessToken,
            refresh_token_updated_at: expect.any(Date),
            refresh_token_expires_at: expect.any(Date),
          })
        );
      });
    });

    describe('When transaction fails', () => {
      let result: RefreshResult;

      beforeEach(async () => {
        mockDataSource.transaction.mockRejectedValue(new Error('DB connection lost'));

        result = await service.refreshTokenForUser(fakeUserId);
      });

      it('should return TransientFailure', () => {
        expect(result).toBe(RefreshResult.TransientFailure);
      });
    });
  });
});