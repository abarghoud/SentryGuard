import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { TeslaScopes } from '@sentryguard/beta-domain';
import { AccessTokenService } from './access-token.service';
import { User } from '../../../entities/user.entity';
import {
  TeslaTokenRefreshService,
  RefreshResult,
} from './tesla-token-refresh.service';
import { mock, MockProxy } from 'jest-mock-extended';

jest.mock('jsonwebtoken');
import { decode } from 'jsonwebtoken';
const mockedDecode = decode as jest.MockedFunction<typeof decode>;

jest.mock('../../../common/utils/crypto.util');
import { decrypt } from '../../../common/utils/crypto.util';
const mockedDecrypt = decrypt as jest.MockedFunction<typeof decrypt>;

describe('The AccessTokenService class', () => {
  let service: AccessTokenService;
  let mockTeslaTokenRefreshService: MockProxy<TeslaTokenRefreshService>;

  const mockUserRepository = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    mockTeslaTokenRefreshService = mock<TeslaTokenRefreshService>();
    mockTeslaTokenRefreshService.refreshTokenForUser.mockResolvedValue(
      RefreshResult.Success
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AccessTokenService,
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
        {
          provide: TeslaTokenRefreshService,
          useValue: mockTeslaTokenRefreshService,
        },
      ],
    }).compile();

    service = module.get<AccessTokenService>(AccessTokenService);

    jest.clearAllMocks();
    mockedDecrypt.mockClear();
    mockedDecode.mockClear();
    mockUserRepository.findOne.mockResolvedValue(null);
  });

  describe('The getAccessTokenForUserId() method', () => {
    describe('When the user exists and token is valid', () => {
      const fakeUserId = 'user-123';
      const fakeDecryptedToken = 'decrypted-access-token';
      let result: string | null;

      beforeEach(async () => {
        mockUserRepository.findOne.mockResolvedValue({
          userId: fakeUserId,
          access_token: 'encrypted-token',
          expires_at: new Date(Date.now() + 3600000),
        } as User);
        mockedDecrypt.mockReturnValue(fakeDecryptedToken);

        result = await service.getAccessTokenForUserId(fakeUserId);
      });

      it('should return the decrypted access token', () => {
        expect(result).toBe(fakeDecryptedToken);
      });
    });

    describe('When the user does not exist', () => {
      let result: string | null;

      beforeEach(async () => {
        mockUserRepository.findOne.mockResolvedValue(null);

        result = await service.getAccessTokenForUserId('unknown-user-id');
      });

      it('should return null', () => {
        expect(result).toBeNull();
      });
    });

    describe('When the token is expired and refresh succeeds', () => {
      const fakeUserId = 'expired-user-id';
      const fakeDecryptedToken = 'decrypted-new-token';
      let result: string | null;

      beforeEach(async () => {
        const expiredUser = {
          userId: fakeUserId,
          access_token: 'encrypted-expired-token',
          expires_at: new Date(Date.now() - 3600000),
        } as User;

        const refreshedUser = {
          userId: fakeUserId,
          access_token: 'encrypted-new-token',
          expires_at: new Date(Date.now() + 3600000),
        } as User;

        mockUserRepository.findOne
          .mockResolvedValueOnce(expiredUser)
          .mockResolvedValueOnce(refreshedUser);

        mockTeslaTokenRefreshService.refreshTokenForUser.mockResolvedValue(
          RefreshResult.Success
        );
        mockedDecrypt.mockReturnValue(fakeDecryptedToken);

        result = await service.getAccessTokenForUserId(fakeUserId);
      });

      it('should return the refreshed decrypted token', () => {
        expect(result).toBe(fakeDecryptedToken);
      });

      it('should call refresh service', () => {
        expect(
          mockTeslaTokenRefreshService.refreshTokenForUser
        ).toHaveBeenCalledWith(fakeUserId);
      });
    });

    describe('When the token is expired and refresh fails', () => {
      const fakeUserId = 'expired-user-id';
      let result: string | null;

      beforeEach(async () => {
        mockUserRepository.findOne.mockResolvedValue({
          userId: fakeUserId,
          access_token: 'encrypted-expired-token',
          expires_at: new Date(Date.now() - 3600000),
        } as User);

        mockTeslaTokenRefreshService.refreshTokenForUser.mockResolvedValue(
          RefreshResult.AuthenticationExpired
        );

        result = await service.getAccessTokenForUserId(fakeUserId);
      });

      it('should return null', () => {
        expect(result).toBeNull();
      });
    });

    describe('When two callers need the same expired token at once', () => {
      const fakeUserId = 'shared-refresh-user-id';
      let resolveRefresh: (result: RefreshResult) => void;

      beforeEach(async () => {
        resolveRefresh = () => undefined;
        mockUserRepository.findOne.mockResolvedValue({
          userId: fakeUserId,
          access_token: 'encrypted-expired-token',
          expires_at: new Date(Date.now() - 3600000),
        } as User);
        mockTeslaTokenRefreshService.refreshTokenForUser.mockReturnValue(
          new Promise((resolve) => {
            resolveRefresh = resolve;
          })
        );

        const callers = [service.getAccessTokenForUserId(fakeUserId), service.getAccessTokenForUserId(fakeUserId)];
        await new Promise<void>((resolve) => setImmediate(resolve));
        resolveRefresh(RefreshResult.AuthenticationExpired);
        await Promise.all(callers);
      });

      it('should refresh the token once', () => {
        expect(mockTeslaTokenRefreshService.refreshTokenForUser).toHaveBeenCalledTimes(1);
      });
    });

    describe('When the token expires again after a finished refresh', () => {
      const fakeUserId = 'refresh-again-user-id';

      beforeEach(async () => {
        mockUserRepository.findOne.mockResolvedValue({
          userId: fakeUserId,
          access_token: 'encrypted-expired-token',
          expires_at: new Date(Date.now() - 3600000),
        } as User);
        mockTeslaTokenRefreshService.refreshTokenForUser.mockResolvedValue(
          RefreshResult.AuthenticationExpired
        );

        await service.getAccessTokenForUserId(fakeUserId);
        await service.getAccessTokenForUserId(fakeUserId);
      });

      it('should refresh the token again', () => {
        expect(mockTeslaTokenRefreshService.refreshTokenForUser).toHaveBeenCalledTimes(2);
      });
    });

    describe('When decryption fails', () => {
      const fakeUserId = 'user-with-bad-token';
      let result: string | null;

      beforeEach(async () => {
        mockUserRepository.findOne.mockResolvedValue({
          userId: fakeUserId,
          access_token: 'corrupted-token',
          expires_at: new Date(Date.now() + 3600000),
        } as User);

        mockedDecrypt.mockImplementation(() => {
          throw new Error('Decryption failed');
        });

        result = await service.getAccessTokenForUserId(fakeUserId);
      });

      it('should return null', () => {
        expect(result).toBeNull();
      });
    });

    describe('When the token is expired and refresh returns AlreadyRefreshed', () => {
      const fakeUserId = 'expired-user-id';
      const fakeDecryptedToken = 'decrypted-new-token';
      let result: string | null;

      beforeEach(async () => {
        const expiredUser = {
          userId: fakeUserId,
          access_token: 'encrypted-expired-token',
          expires_at: new Date(Date.now() - 3600000),
        } as User;

        const refreshedUser = {
          userId: fakeUserId,
          access_token: 'encrypted-new-token',
          expires_at: new Date(Date.now() + 3600000),
        } as User;

        mockUserRepository.findOne
          .mockResolvedValueOnce(expiredUser)
          .mockResolvedValueOnce(refreshedUser);

        mockTeslaTokenRefreshService.refreshTokenForUser.mockResolvedValue(
          RefreshResult.AlreadyRefreshed
        );
        mockedDecrypt.mockReturnValue(fakeDecryptedToken);

        result = await service.getAccessTokenForUserId(fakeUserId);
      });

      it('should return the refreshed decrypted token', () => {
        expect(result).toBe(fakeDecryptedToken);
      });
    });
  });

  describe('The hasVehicleCommandsScope() method', () => {
    const fakeUserId = 'user-123';
    const fakeToken = 'fake-decrypted-token';

    beforeEach(() => {
      mockUserRepository.findOne.mockResolvedValue({
        userId: fakeUserId,
        access_token: 'encrypted-token',
        expires_at: new Date(Date.now() + 3600000),
      } as User);
      mockedDecrypt.mockReturnValue(fakeToken);
    });

    describe('When the token is null', () => {
      it('should return false', async () => {
        mockUserRepository.findOne.mockResolvedValue(null);
        const result = await service.hasVehicleCommandsScope(fakeUserId);
        expect(result).toBe(false);
      });
    });

    describe('When the decoded token does not have scp property', () => {
      it('should return false', async () => {
        mockedDecode.mockReturnValue({ some: 'data' });
        const result = await service.hasVehicleCommandsScope(fakeUserId);
        expect(result).toBe(false);
      });
    });

    describe('When the decoded token has scp property without vehicle_cmds', () => {
      it('should return false', async () => {
        mockedDecode.mockReturnValue({ scp: [TeslaScopes.OPENID, TeslaScopes.OFFLINE_ACCESS] });
        const result = await service.hasVehicleCommandsScope(fakeUserId);
        expect(result).toBe(false);
      });
    });

    describe('When the decoded token has scp property with vehicle_cmds', () => {
      it('should return true', async () => {
        mockedDecode.mockReturnValue({ scp: [TeslaScopes.OPENID, TeslaScopes.VEHICLE_CMDS, TeslaScopes.OFFLINE_ACCESS] });
        const result = await service.hasVehicleCommandsScope(fakeUserId);
        expect(result).toBe(true);
      });
    });
  });

  describe('The includesVehicleCommandsScope() method', () => {
    it('should return true when the token lists vehicle_cmds', () => {
      mockedDecode.mockReturnValue({ scp: [TeslaScopes.VEHICLE_CMDS] });

      expect(service.includesVehicleCommandsScope('token')).toBe(true);
    });

    it('should return false when the token omits vehicle_cmds', () => {
      mockedDecode.mockReturnValue({ scp: [TeslaScopes.OPENID] });

      expect(service.includesVehicleCommandsScope('token')).toBe(false);
    });

    it('should return false when the token cannot be decoded', () => {
      mockedDecode.mockReturnValue(null);

      expect(service.includesVehicleCommandsScope('token')).toBe(false);
    });
  });
});