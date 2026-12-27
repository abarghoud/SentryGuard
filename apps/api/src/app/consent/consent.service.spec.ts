import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull } from 'typeorm';
import { mock } from 'jest-mock-extended';
import {
  ConsentService,
  ConsentData,
  ConsentStatus,
  ConsentTextResponse,
} from './consent.service';
import { UserConsent } from '../../entities/user-consent.entity';
import { User } from '../../entities/user.entity';
import { Vehicle } from '../../entities/vehicle.entity';
import { ConsentRevokedHandlerSymbol } from './interfaces/consent-revoked-handler.interface';
import type { ConsentRevokedHandler } from './interfaces/consent-revoked-handler.interface';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import * as crypto from 'crypto';
import i18n from '../../i18n';

jest.mock('crypto');
const mockedCrypto = crypto as jest.Mocked<typeof crypto>;

jest.mock('../../i18n', () => ({
  __esModule: true,
  default: {
    t: jest.fn((key: string) => `translated_${key}`),
  },
}));

const translateWithLocales = (key: string, options?: { lng?: string; ns?: string }): string => {
  const actualI18n = jest.requireActual('../../i18n').default as typeof i18n;

  return actualI18n.t(key, options);
};

const mockConsentRepository = {
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
};

const mockUserRepository = {
  findOne: jest.fn(),
  remove: jest.fn(),
  delete: jest.fn(),
};

const mockVehicleRepository = {
  find: jest.fn(),
};

const mockConsentRevokedHandler: jest.Mocked<ConsentRevokedHandler> = {
  handleAccountDeleted: jest.fn(),
  handleConsentRevoked: jest.fn(),
};

describe('The ConsentService class', () => {
  let service: ConsentService;

  describe('The ACTIVE_VERSION constant', () => {
    it('should be v3', () => {
      expect(ConsentService.ACTIVE_VERSION).toBe('v3');
    });
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConsentService,
        {
          provide: getRepositoryToken(UserConsent),
          useValue: mockConsentRepository,
        },
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
        {
          provide: getRepositoryToken(Vehicle),
          useValue: mockVehicleRepository,
        },
        {
          provide: ConsentRevokedHandlerSymbol,
          useValue: mockConsentRevokedHandler,
        },
      ],
    }).compile();

    service = module.get<ConsentService>(ConsentService);

    jest.clearAllMocks();

    const mockHashInstance = mock<crypto.Hash>();
    mockHashInstance.update.mockReturnThis();
    mockHashInstance.digest.mockReturnValue('mock-hash-value');
    mockedCrypto.createHash = jest.fn().mockReturnValue(mockHashInstance);

    mockVehicleRepository.find.mockResolvedValue([]);
    mockConsentRevokedHandler.handleConsentRevoked.mockResolvedValue(undefined);
    mockConsentRepository.delete.mockResolvedValue({ affected: 1, raw: {} });
    mockUserRepository.delete.mockResolvedValue({ affected: 1, raw: {} });
  });

  describe('The acceptConsent() method', () => {
    const userId = 'test-user-id';
    const consentData: ConsentData = {
      version: ConsentService.ACTIVE_VERSION,
      locale: 'en',
      userAgent: 'test-agent',
      appTitle: 'SentryGuard',
      partnerName: 'SentryGuardOrg',
    };

    let result: UserConsent;
    let mockUser: User;
    let mockConsent: UserConsent;

    beforeEach(() => {
      mockUser = { userId } as User;
      mockConsent = {
        id: 'consent-id',
        userId,
        ...consentData,
        textHash: 'mock-hash-value',
        acceptedAt: new Date(),
      } as UserConsent;
    });

    describe('When user exists and consent is accepted', () => {
      beforeEach(async () => {
        mockUserRepository.findOne.mockResolvedValue(mockUser);
        mockConsentRepository.update.mockResolvedValue({ affected: 1 });
        mockConsentRepository.create.mockReturnValue(mockConsent);
        mockConsentRepository.save.mockResolvedValue(mockConsent);
        result = await service.acceptConsent(userId, consentData);
      });

      it('should return created consent', () => {
        expect(result).toEqual(mockConsent);
      });

      it('should check if user exists', () => {
        expect(mockUserRepository.findOne).toHaveBeenCalledWith({
          where: { userId },
        });
      });

      it('should revoke existing active consents', () => {
        expect(mockConsentRepository.update).toHaveBeenCalledWith(
          { userId, revokedAt: IsNull() },
          { revokedAt: expect.any(Date) }
        );
      });

      it('should create new consent', () => {
        expect(mockConsentRepository.create).toHaveBeenCalled();
      });

      it('should save new consent', () => {
        expect(mockConsentRepository.save).toHaveBeenCalled();
      });
    });

    describe('When user does not exist', () => {
      let act: () => Promise<UserConsent>;

      beforeEach(() => {
        mockUserRepository.findOne.mockResolvedValue(null);
        act = () => service.acceptConsent(userId, consentData);
      });

      it('should throw NotFoundException', async () => {
        await expect(act()).rejects.toThrow(NotFoundException);
      });

      it('should not create consent', () => {
        expect(mockConsentRepository.create).not.toHaveBeenCalled();
      });
    });

    describe('When accepting consent', () => {
      beforeEach(async () => {
        mockUserRepository.findOne.mockResolvedValue(mockUser);
        mockConsentRepository.update.mockResolvedValue({ affected: 1 });
        mockConsentRepository.create.mockReturnValue(mockConsent);
        mockConsentRepository.save.mockResolvedValue(mockConsent);
        result = await service.acceptConsent(userId, consentData);
      });

      it('should generate textHash', () => {
        expect(mockedCrypto.createHash).toHaveBeenCalled();
      });

      it('should use generated textHash', () => {
        expect(mockConsentRepository.create).toHaveBeenCalledWith(
          expect.objectContaining({
            textHash: 'mock-hash-value',
          })
        );
      });
    });
  });

  describe('The getConsentText() method', () => {
    let result: ConsentTextResponse;
    let version: string;
    let locale: string;

    describe('When the user accepted the version just before the requested one', () => {
      beforeEach(() => {
        result = service.getConsentText('v3', 'en', 'v2');
      });

      it('should summarize what the requested version changes', () => {
        expect(result.changes).toHaveLength(1);
      });
    });

    describe('When the accepted version is not given', () => {
      beforeEach(() => {
        result = service.getConsentText('v3', 'en');
      });

      it('should summarize nothing', () => {
        expect(result.changes).toStrictEqual([]);
      });
    });

    describe('When called with version and locale', () => {
      beforeEach(() => {
        version = ConsentService.ACTIVE_VERSION;
        locale = 'en';
        result = service.getConsentText(version, locale);
      });

      it('should return consent text response with version', () => {
        expect(result.version).toBe(version);
      });

      it('should return consent text response with locale', () => {
        expect(result.locale).toBe(locale);
      });

      it('should include version in text', () => {
        expect(result.text).toContain(`Version: ${version}`);
      });

      it('should include locale in text', () => {
        expect(result.text).toContain(`Locale: ${locale}`);
      });

      it('should include partner name in text', () => {
        expect(result.text).toContain('Partner: SentryGuardOrg');
      });

      it('should include app title in text', () => {
        expect(result.text).toContain('App: SentryGuard');
      });

      it('should return textHash', () => {
        expect(result.textHash).toBe('mock-hash-value');
      });

      it('should return partnerName', () => {
        expect(result.partnerName).toBe('SentryGuardOrg');
      });

      it('should return appTitle', () => {
        expect(result.appTitle).toBe('SentryGuard');
      });
    });

    describe('When locale is empty', () => {
      beforeEach(() => {
        version = ConsentService.ACTIVE_VERSION;
        locale = '';
        result = service.getConsentText(version, locale);
      });

      it('should default locale to en', () => {
        expect(result.locale).toBe('en');
      });

      it('should include default locale in text', () => {
        expect(result.text).toContain('Locale: en');
      });
    });

    describe('When text is generated', () => {
      beforeEach(() => {
        result = service.getConsentText(ConsentService.ACTIVE_VERSION, 'en');
      });

      it('should include translated paragraphs', () => {
        expect(result.text).toContain('translated_');
      });

      it('should include Tesla privacy URL', () => {
        expect(result.text).toContain('https://www.tesla.com/legal/privacy');
      });
    });

    describe('When English consent text is generated', () => {
      beforeEach(() => {
        (i18n.t as jest.Mock).mockImplementation(translateWithLocales);
        result = service.getConsentText(ConsentService.ACTIVE_VERSION, 'en');
      });

      it('should say quiet locations only send a yes/no indication', () => {
        expect(result.text).toContain('a yes/no indication of whether the vehicle is at the Home, Work or a Favorite saved in its navigation');
      });

      it('should state that the position of the vehicle is not collected', () => {
        expect(result.text).toContain("never the vehicle's position or the address of these places");
      });
    });

    describe('When French consent text is generated', () => {
      beforeEach(() => {
        (i18n.t as jest.Mock).mockImplementation(translateWithLocales);
        result = service.getConsentText(ConsentService.ACTIVE_VERSION, 'fr');
      });

      it('should say quiet locations only send a yes/no indication', () => {
        expect(result.text).toContain('une indication oui/non précisant si le véhicule se trouve au Domicile, au Travail ou à un Favori enregistré dans sa navigation');
      });

      it('should state that the position of the vehicle is not collected', () => {
        expect(result.text).toContain("jamais la position du véhicule ni l'adresse de ces lieux");
      });
    });
  });

  describe('The getCurrentConsent() method', () => {
    const userId = 'test-user-id';
    let result: ConsentStatus;

    describe('When no consent exists', () => {
      beforeEach(async () => {
        mockConsentRepository.findOne.mockResolvedValue(null);
        result = await service.getCurrentConsent(userId);
      });

      it('should return hasConsent false', () => {
        expect(result.hasConsent).toBe(false);
      });

      it('should return isRevoked false', () => {
        expect(result.isRevoked).toBe(false);
      });

      it('should not return latestConsent', () => {
        expect(result.latestConsent).toBeUndefined();
      });
    });

    describe('When active consent exists', () => {
      let mockConsent: UserConsent;

      beforeEach(async () => {
        mockConsent = {
          id: 'consent-id',
          userId,
          version: ConsentService.ACTIVE_VERSION,
          acceptedAt: new Date(),
          revokedAt: null,
        } as unknown as UserConsent;
        mockConsentRepository.findOne.mockResolvedValue(mockConsent);
        result = await service.getCurrentConsent(userId);
      });

      it('should return hasConsent true', () => {
        expect(result.hasConsent).toBe(true);
      });

      it('should return isRevoked false', () => {
        expect(result.isRevoked).toBe(false);
      });

      it('should return latestConsent', () => {
        expect(result.latestConsent).toEqual(mockConsent);
      });
    });

    describe('When consent of an inactive version exists', () => {
      let mockConsent: UserConsent;

      beforeEach(async () => {
        mockConsent = {
          id: 'consent-id',
          userId,
          version: 'v1',
          acceptedAt: new Date(),
          revokedAt: null,
        } as unknown as UserConsent;
        mockConsentRepository.findOne.mockResolvedValue(mockConsent);
        result = await service.getCurrentConsent(userId);
      });

      it('should return hasConsent false', () => {
        expect(result.hasConsent).toBe(false);
      });

      it('should return isRevoked false', () => {
        expect(result.isRevoked).toBe(false);
      });

      it('should not return latestConsent', () => {
        expect(result.latestConsent).toBeUndefined();
      });

      it('should return the version the user accepted', () => {
        expect(result.acceptedVersion).toBe('v1');
      });
    });

    describe('When consent is revoked', () => {
      let mockConsent: UserConsent;

      beforeEach(async () => {
        mockConsent = {
          id: 'consent-id',
          userId,
          version: ConsentService.ACTIVE_VERSION,
          acceptedAt: new Date(),
          revokedAt: new Date(),
        } as UserConsent;
        mockConsentRepository.findOne.mockResolvedValue(mockConsent);
        result = await service.getCurrentConsent(userId);
      });

      it('should return hasConsent false', () => {
        expect(result.hasConsent).toBe(false);
      });

      it('should return isRevoked true', () => {
        expect(result.isRevoked).toBe(true);
      });

      it('should not return latestConsent', () => {
        expect(result.latestConsent).toBeUndefined();
      });

      it('should not return an accepted version', () => {
        expect(result.acceptedVersion).toBeUndefined();
      });
    });
  });

  describe('The revokeConsent() method', () => {
    const userId = 'test-user-id';
    let act: () => Promise<void>;

    describe('When active consent exists', () => {
      let mockConsent: UserConsent;
      let mockUser: User;
      let mockVehicles: Vehicle[];

      beforeEach(async () => {
        mockConsent = {
          id: 'consent-id',
          userId,
          version: ConsentService.ACTIVE_VERSION,
          acceptedAt: new Date(),
          revokedAt: null,
        } as unknown as UserConsent;

        mockUser = {
          userId,
          email: 'test@example.com',
        } as User;

        mockVehicles = [
          {
            id: 'vehicle-1',
            userId,
            vin: 'VIN123456789',
            sentry_mode_monitoring_enabled: true,
          } as Vehicle,
          {
            id: 'vehicle-2',
            userId,
            vin: 'VIN987654321',
            sentry_mode_monitoring_enabled: true,
          } as Vehicle,
        ];

        mockConsentRepository.findOne.mockResolvedValue(mockConsent);
        mockUserRepository.findOne.mockResolvedValue(mockUser);
        mockVehicleRepository.find.mockResolvedValue(mockVehicles);
        mockConsentRevokedHandler.handleConsentRevoked.mockResolvedValue(
          undefined,
        );
        mockConsentRepository.delete.mockResolvedValue({ affected: 1, raw: {} });
        mockUserRepository.delete.mockResolvedValue({ affected: 1, raw: {} });

        act = () => service.revokeConsent(userId);
        await act();
      });

      it('should find active consent', () => {
        expect(mockConsentRepository.findOne).toHaveBeenCalledWith({
          where: { userId, revokedAt: IsNull() },
          order: { acceptedAt: 'DESC' },
        });
      });

      it('should find all vehicles for the user', () => {
        expect(mockVehicleRepository.find).toHaveBeenCalledWith({
          where: { userId },
        });
      });

      it('should call consent revoked handler with correct event', () => {
        expect(mockConsentRevokedHandler.handleConsentRevoked).toHaveBeenCalledWith({
          userId,
          vehicleVins: ['VIN123456789', 'VIN987654321'],
        });
      });

      it('should delete the user account (which cascade-deletes consents)', () => {
        expect(mockUserRepository.delete).toHaveBeenCalledWith({ userId });
      });

      it('should report the deleted account with its vehicles', () => {
        expect(mockConsentRevokedHandler.handleAccountDeleted).toHaveBeenCalledWith({
          userId,
          vehicleVins: ['VIN123456789', 'VIN987654321'],
        });
      });

      it('should only report the deleted account once the user is deleted', () => {
        const [deletionOrder] = mockUserRepository.delete.mock.invocationCallOrder;
        const [reportOrder] = mockConsentRevokedHandler.handleAccountDeleted.mock.invocationCallOrder;

        expect(reportOrder).toBeGreaterThan(deletionOrder);
      });
    });

    describe('When no active consent exists', () => {
      beforeEach(() => {
        mockConsentRepository.findOne.mockResolvedValue(null);
        act = () => service.revokeConsent(userId);
      });

      it('should throw BadRequestException', async () => {
        await expect(act()).rejects.toThrow(BadRequestException);
      });

      it('should not call consent revoked handler', async () => {
        try {
          await act();
        } catch {
          // Expected to throw
        }
        expect(mockConsentRevokedHandler.handleConsentRevoked).not.toHaveBeenCalled();
      });

      it('should not delete user account', async () => {
        try {
          await act();
        } catch {
          // Expected to throw
        }
        expect(mockUserRepository.delete).not.toHaveBeenCalled();
      });
    });

    describe('When user has no vehicles', () => {
      let mockConsent: UserConsent;
      let mockUser: User;

      beforeEach(async () => {
        mockConsent = {
          id: 'consent-id',
          userId,
          version: ConsentService.ACTIVE_VERSION,
          acceptedAt: new Date(),
          revokedAt: null,
        } as unknown as UserConsent;

        mockUser = {
          userId,
          email: 'test@example.com',
        } as User;

        mockConsentRepository.findOne.mockResolvedValue(mockConsent);
        mockUserRepository.findOne.mockResolvedValue(mockUser);
        mockVehicleRepository.find.mockResolvedValue([]);
        mockConsentRepository.delete.mockResolvedValue({ affected: 1, raw: {} });
        mockUserRepository.delete.mockResolvedValue({ affected: 1, raw: {} });

        act = () => service.revokeConsent(userId);
        await act();
      });

      it('should call consent revoked handler with empty vehicle list', () => {
        expect(mockConsentRevokedHandler.handleConsentRevoked).toHaveBeenCalledWith({
          userId,
          vehicleVins: [],
        });
      });

      it('should still delete the user account', () => {
        expect(mockUserRepository.delete).toHaveBeenCalledWith({ userId });
      });
    });

    describe('When consent revoked handler fails', () => {
      let mockConsent: UserConsent;
      let mockUser: User;
      let mockVehicles: Vehicle[];

      beforeEach(async () => {
        mockConsent = {
          id: 'consent-id',
          userId,
          version: ConsentService.ACTIVE_VERSION,
          acceptedAt: new Date(),
          revokedAt: null,
        } as unknown as UserConsent;

        mockUser = {
          userId,
          email: 'test@example.com',
        } as User;

        mockVehicles = [
          {
            id: 'vehicle-1',
            userId,
            vin: 'VIN123456789',
            sentry_mode_monitoring_enabled: true,
          } as Vehicle,
        ];

        mockConsentRepository.findOne.mockResolvedValue(mockConsent);
        mockUserRepository.findOne.mockResolvedValue(mockUser);
        mockVehicleRepository.find.mockResolvedValue(mockVehicles);
        mockConsentRevokedHandler.handleConsentRevoked.mockResolvedValue(
          undefined,
        );
        mockConsentRepository.delete.mockResolvedValue({ affected: 1, raw: {} });
        mockUserRepository.delete.mockResolvedValue({ affected: 1, raw: {} });

        act = () => service.revokeConsent(userId);
        await act();
      });

      it('should still delete the user account after handler completes', () => {
        expect(mockUserRepository.delete).toHaveBeenCalledWith({ userId });
      });
    });
  });

});
