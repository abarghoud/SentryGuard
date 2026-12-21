import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { TelemetryConfigService } from './telemetry-config.service';
import { ConfigureTelemetryResult } from './telemetry-config.types';
import { AccessTokenService } from '../auth/services/access-token.service';
import { AuthService } from '../auth/auth.service';
import { TeslaPartnerAuthService } from '../auth/tesla-partner-auth.service';
import { Vehicle } from '../../entities/vehicle.entity';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

const mockAxiosInstance = {
  get: jest.fn(),
  post: jest.fn(),
  delete: jest.fn(),
};

mockedAxios.create = jest.fn().mockReturnValue(mockAxiosInstance);

const mockAccessTokenService = {
  getAccessTokenForUserId: jest.fn(),
  getAccessToken: jest.fn(),
};

const mockAuthService = {
  invalidateUserTokens: jest.fn(),
};

const mockPartnerAuthService = {
  getPartnerToken: jest.fn(),
};

const mockVehicleRepository = {
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  find: jest.fn(),
  upsert: jest.fn(),
};

describe('TelemetryConfigService', () => {
  let service: TelemetryConfigService;

  beforeEach(async () => {
    process.env.ACCESS_TOKEN = 'test_access_token';
    process.env.LETS_ENCRYPT_CERTIFICATE =
      Buffer.from('test_certificate').toString('base64');
    process.env.TESLA_FLEET_TELEMETRY_SERVER_HOSTNAME = 'test-hostname';
    process.env.TESLA_API_BASE_URL = 'https://vehicle-command.test:4443';
    process.env.TESLA_PROXY_CA_CERT_BASE64 =
      Buffer.from('-----BEGIN CERTIFICATE-----\nfake\n-----END CERTIFICATE-----\n').toString('base64');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TelemetryConfigService,
        {
          provide: AccessTokenService,
          useValue: mockAccessTokenService,
        },
        {
          provide: AuthService,
          useValue: mockAuthService,
        },
        {
          provide: TeslaPartnerAuthService,
          useValue: mockPartnerAuthService,
        },
        {
          provide: getRepositoryToken(Vehicle),
          useValue: mockVehicleRepository,
        },
      ],
    }).compile();

    service = module.get<TelemetryConfigService>(TelemetryConfigService);

    jest.clearAllMocks();
  });

  afterEach(() => {
    delete process.env.ACCESS_TOKEN;
    delete process.env.LETS_ENCRYPT_CERTIFICATE;
    delete process.env.TESLA_FLEET_TELEMETRY_SERVER_HOSTNAME;
    delete process.env.TESLA_API_BASE_URL;
    delete process.env.TESLA_PROXY_CA_CERT_BASE64;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('When the Tesla API cannot reach the vehicle', () => {
    const userId = 'test-user-id';
    const buildTeslaTimeoutError = (data: unknown, status = 500) => ({
      isAxiosError: true,
      message: 'Request failed',
      response: { status, data },
    });

    let errorSpy: jest.SpyInstance;
    let warnSpy: jest.SpyInstance;

    beforeEach(() => {
      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('token');
      errorSpy = jest.spyOn(service['logger'], 'error').mockImplementation();
      warnSpy = jest.spyOn(service['logger'], 'warn').mockImplementation();
    });

    afterEach(() => {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    });

    describe('When Tesla answers "context deadline exceeded"', () => {
      beforeEach(async () => {
        mockAxiosInstance.get.mockRejectedValue(
          buildTeslaTimeoutError({ error: 'context deadline exceeded', error_description: '' })
        );

        await service.getVehicles(userId);
      });

      it('should not log at error level', () => {
        expect(errorSpy).not.toHaveBeenCalled();
      });

      it('should log at warn level', () => {
        expect(warnSpy).toHaveBeenCalledWith('Error fetching vehicles:', {
          error: 'context deadline exceeded',
          error_description: '',
        });
      });
    });

    describe('When the request times out client-side', () => {
      beforeEach(async () => {
        mockAxiosInstance.get.mockRejectedValue({
          isAxiosError: true,
          code: 'ECONNABORTED',
          message: 'timeout of 10000ms exceeded',
        });

        await service.getVehicles(userId);
      });

      it('should log at warn level', () => {
        expect(errorSpy).not.toHaveBeenCalled();
        expect(warnSpy).toHaveBeenCalled();
      });
    });

    describe('When Tesla answers an unexpected server error', () => {
      beforeEach(async () => {
        mockAxiosInstance.get.mockRejectedValue(
          buildTeslaTimeoutError({ error: 'internal_error' })
        );

        await service.getVehicles(userId);
      });

      it('should still log at error level', () => {
        expect(errorSpy).toHaveBeenCalled();
        expect(warnSpy).not.toHaveBeenCalled();
      });
    });
  });

  describe('When the Tesla token has been revoked', () => {
    const userId = 'test-user-id';
    let errorSpy: jest.SpyInstance;
    let warnSpy: jest.SpyInstance;

    beforeEach(async () => {
      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('token');
      mockAuthService.invalidateUserTokens.mockResolvedValue(undefined);
      errorSpy = jest.spyOn(service['logger'], 'error').mockImplementation();
      warnSpy = jest.spyOn(service['logger'], 'warn').mockImplementation();
      mockAxiosInstance.get.mockRejectedValue({
        isAxiosError: true,
        message: 'Request failed with status code 401',
        response: { status: 401, data: { error: 'token revoked' } },
      });

      await service.getVehicles(userId).catch(() => undefined);
    });

    afterEach(() => {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    });

    it('should not log at error level', () => {
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('should still invalidate the user tokens', () => {
      expect(mockAuthService.invalidateUserTokens).toHaveBeenCalledWith(userId);
    });
  });

  describe('When a revoked token propagates through applyTelemetryFieldPatch', () => {
    const userId = 'test-user-id';
    const vin = 'VIN123';
    let errorSpy: jest.SpyInstance;

    beforeEach(async () => {
      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('token');
      mockAuthService.invalidateUserTokens.mockResolvedValue(undefined);
      errorSpy = jest.spyOn(service['logger'], 'error').mockImplementation();
      jest.spyOn(service['logger'], 'warn').mockImplementation();
      mockAxiosInstance.post.mockRejectedValue({
        isAxiosError: true,
        message: 'Request failed with status code 401',
        response: { status: 401, data: { error: 'token revoked' } },
      });

      await service.applyTelemetryFieldPatch(vin, userId, { config: null }, { fieldsToDelete: [], fieldsToUpsert: { SentryMode: { interval_seconds: 30 } } });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should not log at error level', () => {
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  describe('getVehicles', () => {
    it('should return empty array and log a warning when the user has no valid token', async () => {
      const userId = 'test-user-id';
      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue(null);
      const errorSpy = jest.spyOn(service['logger'], 'error').mockImplementation();
      const warnSpy = jest.spyOn(service['logger'], 'warn').mockImplementation();

      const result = await service.getVehicles(userId);

      expect(result).toEqual([]);
      expect(errorSpy).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        'Error fetching vehicles:',
        'Invalid or expired token for this user'
      );
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    });
    it('should return vehicles with telemetry data when userId is provided', async () => {
      const userId = 'test-user-id';
      const userToken = 'user-access-token';
      const mockVehicles = [
        { vin: 'VIN123', display_name: 'Tesla Model 3' },
        { vin: 'VIN456', display_name: 'Tesla Model Y' },
      ];

      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue(userToken);
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: { response: mockVehicles },
      });

      const mockDbVehicles = [
        { vin: 'VIN123', sentry_mode_monitoring_enabled: true, quiet_at_home: true, quiet_includes_break_in: true },
        { vin: 'VIN456', sentry_mode_monitoring_enabled: false },
      ];

      jest
        .spyOn(service, 'checkTelemetryConfig')
        .mockImplementation(async (vin: string) =>
          vin === 'VIN123'
            ? {
              key_paired: true,
              config: {
                hostname: 'h',
                ca: 'c',
                fields: { SentryMode: { interval_seconds: 30 } },
              },
            }
            : {
              key_paired: true,
              config: null,
            }
        );

      mockVehicleRepository.find.mockResolvedValue(mockDbVehicles);

      const result = await service.getVehicles(userId);

      expect(result).toEqual([
        { ...mockVehicles[0], sentry_mode_monitoring_enabled: true, break_in_monitoring_enabled: false, key_paired: true, break_in_offensive_response: 'DISABLED', break_in_auto_sentry_mode_enabled: false, sentry_alert_sound: 'default', break_in_alert_sound: 'default', break_in_sensitivity: 'single_pull', break_in_reaction_delay_seconds: 5, quiet_at_home: true, quiet_at_work: false, quiet_at_favorites: false, quiet_includes_break_in: true },
        { ...mockVehicles[1], sentry_mode_monitoring_enabled: false, break_in_monitoring_enabled: false, key_paired: true, break_in_offensive_response: 'DISABLED', break_in_auto_sentry_mode_enabled: false, sentry_alert_sound: 'default', break_in_alert_sound: 'default', break_in_sensitivity: 'single_pull', break_in_reaction_delay_seconds: 5, quiet_at_home: false, quiet_at_work: false, quiet_at_favorites: false, quiet_includes_break_in: false },
      ]);
    });

    it('should return the key pairing state of each vehicle individually', async () => {
      const userId = 'test-user-id';
      const mockVehicles = [
        { vin: 'VIN123', display_name: 'Tesla Model 3' },
        { vin: 'VIN456', display_name: 'Tesla Model Y' },
      ];

      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-access-token');
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: { response: mockVehicles },
      });

      jest
        .spyOn(service, 'checkTelemetryConfig')
        .mockImplementation(async (vin: string) =>
          vin === 'VIN123'
            ? { key_paired: true, config: null }
            : { key_paired: false, config: null }
        );

      mockVehicleRepository.find.mockResolvedValue([]);

      const result = await service.getVehicles(userId);

      expect(result.map((vehicle) => ({ vin: vehicle.vin, key_paired: vehicle.key_paired }))).toEqual([
        { vin: 'VIN123', key_paired: true },
        { vin: 'VIN456', key_paired: false },
      ]);
    });

    it('should return empty array on error', async () => {
      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('test-token');
      const loggerSpy = jest
        .spyOn(service['logger'], 'error')
        .mockImplementation();
      mockAxiosInstance.get.mockRejectedValueOnce(new Error('API Error'));

      const result = await service.getVehicles('test-user-id');

      expect(result).toEqual([]);
      expect(loggerSpy).toHaveBeenCalled();
      loggerSpy.mockRestore();
    });

    it('should upsert vehicle in database', async () => {
      const userId = 'test-user-id';
      const mockVehicles = [
        {
          vin: 'VIN123',
          display_name: 'Tesla Model 3',
          vehicle_state: { car_type: 'model3' },
        },
      ];

      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-token');
      mockAxiosInstance.get
        .mockResolvedValueOnce({
          data: { response: mockVehicles },
        })
        .mockResolvedValueOnce({
          data: { response: { config: null } },
        });

      mockVehicleRepository.find.mockResolvedValue([
        { vin: 'VIN123', sentry_mode_monitoring_enabled: false },
      ]);

      await service.getVehicles(userId);

      expect(mockVehicleRepository.upsert).toHaveBeenCalledWith(
        {
          userId,
          vin: 'VIN123',
          display_name: 'Tesla Model 3',
          sentry_mode_monitoring_enabled: false,
          break_in_monitoring_enabled: false,
        },
        { conflictPaths: ['userId', 'vin'], skipUpdateIfNoValuesChanged: true }
      );
    });

    it('should upsert vehicle with updated display_name', async () => {
      const userId = 'test-user-id';
      const mockVehicles = [{ vin: 'VIN123', display_name: 'Updated Name' }];

      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-token');
      mockAxiosInstance.get
        .mockResolvedValueOnce({
          data: { response: mockVehicles },
        })
        .mockResolvedValueOnce({
          data: { response: { config: null } },
        });

      mockVehicleRepository.find.mockResolvedValue([
        { vin: 'VIN123', display_name: 'Updated Name', sentry_mode_monitoring_enabled: false },
      ]);

      await service.getVehicles(userId);

      expect(mockVehicleRepository.upsert).toHaveBeenCalledWith(
        {
          userId,
          vin: 'VIN123',
          display_name: 'Updated Name',
          sentry_mode_monitoring_enabled: false,
          break_in_monitoring_enabled: false,
        },
        { conflictPaths: ['userId', 'vin'], skipUpdateIfNoValuesChanged: true }
      );
    });

    it('should upsert with sentry_mode_monitoring_enabled true when SentryMode is configured', async () => {
      const userId = 'test-user-id';
      const mockVehicles = [{ vin: 'VIN123', display_name: 'Tesla Model 3' }];

      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-token');
      mockAxiosInstance.get
        .mockResolvedValueOnce({
          data: { response: mockVehicles },
        })
        .mockResolvedValueOnce({
          data: { response: { config: { hostname: 'test.com', fields: { SentryMode: { interval_seconds: 30 } } } } },
        });

      mockVehicleRepository.find.mockResolvedValue([
        { vin: 'VIN123', display_name: 'Tesla Model 3', sentry_mode_monitoring_enabled: true },
      ]);

      await service.getVehicles(userId);

      expect(mockVehicleRepository.upsert).toHaveBeenCalledWith(
        {
          userId,
          vin: 'VIN123',
          display_name: 'Tesla Model 3',
          sentry_mode_monitoring_enabled: true,
          break_in_monitoring_enabled: false,
        },
        { conflictPaths: ['userId', 'vin'], skipUpdateIfNoValuesChanged: true }
      );
    });

    it('should keep sentry_mode_monitoring_enabled false when only break-in fields are configured', async () => {
      const userId = 'test-user-id';
      const mockVehicles = [{ vin: 'VIN123', display_name: 'Tesla Model 3' }];

      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-token');
      mockAxiosInstance.get
        .mockResolvedValueOnce({
          data: { response: mockVehicles },
        })
        .mockResolvedValueOnce({
          data: {
            response: {
              config: {
                hostname: 'test.com',
                fields: {
                  CenterDisplay: { interval_seconds: 30 },
                  ChargePortLatch: { interval_seconds: 30 },
                },
              },
            },
          },
        });

      mockVehicleRepository.find.mockResolvedValue([
        { vin: 'VIN123', display_name: 'Tesla Model 3', sentry_mode_monitoring_enabled: false },
      ]);

      await service.getVehicles(userId);

      expect(mockVehicleRepository.upsert).toHaveBeenCalledWith(
        {
          userId,
          vin: 'VIN123',
          display_name: 'Tesla Model 3',
          sentry_mode_monitoring_enabled: false,
          break_in_monitoring_enabled: true,
        },
        { conflictPaths: ['userId', 'vin'], skipUpdateIfNoValuesChanged: true }
      );
    });
  });



  describe('updateVehicleTelemetryStatus', () => {
    it('should update telemetry status to enabled', async () => {
      const userId = 'test-user-id';
      const vin = 'VIN123';
      const vehicle = { sentry_mode_monitoring_enabled: false };

      mockVehicleRepository.findOne.mockResolvedValue(vehicle);
      mockVehicleRepository.save.mockResolvedValue(vehicle);

      await service.updateVehicleTelemetryStatus(userId, vin, true);

      expect(vehicle.sentry_mode_monitoring_enabled).toBe(true);
      expect(mockVehicleRepository.save).toHaveBeenCalledWith(vehicle);
      expect(mockVehicleRepository.findOne).toHaveBeenCalledWith({
        where: { userId, vin },
      });
    });

    it('should not update if vehicle not found', async () => {
      const userId = 'test-user-id';
      const vin = 'VIN123';

      mockVehicleRepository.findOne.mockResolvedValue(null);

      await service.updateVehicleTelemetryStatus(userId, vin, true);

      expect(mockVehicleRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('checkTelemetryConfig', () => {
    it('should return telemetry config successfully', async () => {
      const vin = 'VIN123';
      const mockConfig = { fields: { SentryMode: { interval_seconds: 30 } } };

      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-access-token');
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: { response: mockConfig },
      });

      const result = await service.checkTelemetryConfig(vin, 'test-user-id');

      expect(result).toEqual(mockConfig);
      expect(mockAxiosInstance.get).toHaveBeenCalledWith(
        `/api/1/vehicles/${vin}/fleet_telemetry_config`,
        expect.objectContaining({
          headers: { Authorization: 'Bearer user-access-token' },
        })
      );
    });

    it('should query fleet_status and set vehicle_command_protocol_required when key_paired is false', async () => {
      const vin = 'VIN123';
      const mockConfig = { key_paired: false, fields: {} };

      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-access-token');
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: { response: mockConfig },
      });
      mockAxiosInstance.post.mockResolvedValueOnce({
        data: { response: { vehicle_info: { [vin]: { vehicle_command_protocol_required: false } } } },
      });

      const result = await service.checkTelemetryConfig(vin, 'test-user-id');

      expect(result).toEqual({ ...mockConfig, vehicle_command_protocol_required: false });
      expect(mockAxiosInstance.post).toHaveBeenCalledWith(
        `/api/1/vehicles/fleet_status`,
        { vins: [vin] },
        expect.objectContaining({
          headers: { Authorization: 'Bearer user-access-token' },
        })
      );
    });

    it('should force vehicle_command_protocol_required to true for Model 3/Y/Cybertruck even if fleet_status returns false', async () => {
      const vin = 'LRWY1234567890'; // 4th char is Y
      const mockConfig = { key_paired: false, fields: {} };

      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-access-token');
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: { response: mockConfig },
      });
      mockAxiosInstance.post.mockResolvedValueOnce({
        data: { response: { vehicle_info: { [vin]: { vehicle_command_protocol_required: false } } } },
      });

      const result = await service.checkTelemetryConfig(vin, 'test-user-id');

      expect(result).toEqual({ ...mockConfig, vehicle_command_protocol_required: true });
    });

    it('should catch error and return config if fleet_status fails when key_paired is false', async () => {
      const vin = 'VIN123';
      const mockConfig = { key_paired: false, fields: {} };
      const loggerSpy = jest.spyOn(service['logger'], 'warn').mockImplementation();

      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-access-token');
      mockAxiosInstance.get.mockResolvedValueOnce({
        data: { response: mockConfig },
      });
      mockAxiosInstance.post.mockRejectedValueOnce(new Error('API Error'));

      const result = await service.checkTelemetryConfig(vin, 'test-user-id');

      expect(result).toEqual(mockConfig);
      expect(loggerSpy).toHaveBeenCalledWith(`Failed to fetch fleet status for ${vin}: Error: API Error`);

      loggerSpy.mockRestore();
    });

    it('should return null on error', async () => {
      const loggerSpy = jest
        .spyOn(service['logger'], 'error')
        .mockImplementation();
      mockAxiosInstance.get.mockRejectedValueOnce(new Error('API Error'));

      const result = await service.checkTelemetryConfig(
        'VIN123',
        'test-user-id'
      );

      expect(result).toBeNull();
      expect(loggerSpy).toHaveBeenCalled();
      loggerSpy.mockRestore();
    });

    describe('When Tesla answers that the vehicle has no configuration', () => {
      beforeEach(() => {
        mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-access-token');
      });

      it('should report an absent configuration for a 404, not an unreadable one', async () => {
        mockAxiosInstance.get.mockRejectedValueOnce({ isAxiosError: true, response: { status: 404 } });

        const result = await service.checkTelemetryConfig('VIN123', 'test-user-id');

        expect(result).toStrictEqual({ config: null });
      });

      it('should report an absent configuration for an empty response', async () => {
        mockAxiosInstance.get.mockResolvedValueOnce({ data: { response: null } });

        const result = await service.checkTelemetryConfig('VIN123', 'test-user-id');

        expect(result).toStrictEqual({ config: null });
      });
    });
  });

  describe('The HTTP client', () => {
    it('should bound every Tesla request to 15 seconds, so a stalled request never holds the lock of a vehicle', () => {
      new TelemetryConfigService(mockAccessTokenService as never, mockAuthService as never, mockPartnerAuthService as never, mockVehicleRepository as never);

      expect(mockedAxios.create).toHaveBeenCalledWith(expect.objectContaining({ timeout: 15_000 }));
    });
  });

  describe('The applyTelemetryFieldPatch() method', () => {
    const vin = 'VIN123';
    const userId = 'test-user-id';
    const currentConfig = {
      config: { ca: 'ca', fields: { CenterDisplay: { interval_seconds: 30 }, SentryMode: { interval_seconds: 30 } }, hostname: 'host' },
    };

    beforeEach(() => {
      mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('user-access-token');
      mockAxiosInstance.post.mockReset();
      mockAxiosInstance.delete.mockReset();
      mockVehicleRepository.findOne.mockReset();
    });

    describe('When fields remain after the patch', () => {
      beforeEach(async () => {
        mockAxiosInstance.post.mockResolvedValueOnce({ data: { response: { updated_vehicles: 1 } } });

        await service.applyTelemetryFieldPatch(vin, userId, currentConfig, {
          fieldsToDelete: ['CenterDisplay'],
          fieldsToUpsert: { LocatedAtHome: { interval_seconds: 30, resend_interval_seconds: 3600 } },
        });
      });

      it('should push the current configuration with the fields added and removed', () => {
        expect(mockAxiosInstance.post).toHaveBeenCalledWith(
          '/api/1/vehicles/fleet_telemetry_config',
          {
            config: {
              ca: 'ca',
              fields: { LocatedAtHome: { interval_seconds: 30, resend_interval_seconds: 3600 }, SentryMode: { interval_seconds: 30 } },
              hostname: 'host',
            },
            vins: [vin],
          },
          expect.anything()
        );
      });
    });

    describe('When no field remains after the patch', () => {
      const lastFields = { fieldsToDelete: ['CenterDisplay', 'SentryMode'], fieldsToUpsert: {} };
      const applyPatch = async (): Promise<ConfigureTelemetryResult | null> =>
        await service.applyTelemetryFieldPatch(vin, userId, currentConfig, lastFields);

      afterEach(() => {
        jest.restoreAllMocks();
      });

      describe('When Tesla deletes the configuration', () => {
        let result: ConfigureTelemetryResult | null;

        beforeEach(async () => {
          mockAxiosInstance.delete.mockResolvedValueOnce({ data: {} });

          result = await applyPatch();
        });

        it('should delete the configuration of the vehicle with the token of the user', () => {
          expect(mockAxiosInstance.delete).toHaveBeenCalledWith(`/api/1/vehicles/${vin}/fleet_telemetry_config`, {
            headers: { Authorization: 'Bearer user-access-token' },
          });
        });

        it('should not push an empty configuration', () => {
          expect(mockAxiosInstance.post).not.toHaveBeenCalled();
        });

        it('should succeed', () => {
          expect(result).toStrictEqual({ skippedVehicle: null, success: true });
        });
      });

      describe('When Tesla answers that the configuration is already gone', () => {
        let result: ConfigureTelemetryResult | null;

        beforeEach(async () => {
          mockAxiosInstance.delete.mockRejectedValueOnce({ isAxiosError: true, message: 'Not Found', response: { status: 404 } });

          result = await applyPatch();
        });

        it('should succeed', () => {
          expect(result).toStrictEqual({ skippedVehicle: null, success: true });
        });
      });

      describe('When Tesla fails to delete the configuration', () => {
        let result: ConfigureTelemetryResult | null;
        let errorSpy: jest.SpyInstance;

        beforeEach(async () => {
          errorSpy = jest.spyOn(service['logger'], 'error').mockImplementation();
          mockAxiosInstance.delete.mockRejectedValueOnce({
            isAxiosError: true,
            message: 'Server Error',
            response: { data: { error: 'Internal Server Error' }, status: 500 },
          });

          result = await applyPatch();
        });

        it('should fail, so the caller does not report the monitoring as removed', () => {
          expect(result).toBeNull();
        });

        it('should log the failure', () => {
          expect(errorSpy).toHaveBeenCalledWith(`❌ Error deleting config for ${vin}:`, { error: 'Internal Server Error' });
        });
      });

      describe('When the user has no valid token', () => {
        let result: ConfigureTelemetryResult | null;
        let errorSpy: jest.SpyInstance;

        beforeEach(async () => {
          errorSpy = jest.spyOn(service['logger'], 'error').mockImplementation();
          jest.spyOn(service['logger'], 'warn').mockImplementation();
          mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue(null);

          result = await applyPatch();
        });

        it('should fail', () => {
          expect(result).toBeNull();
        });

        it('should not log at error level', () => {
          expect(errorSpy).not.toHaveBeenCalled();
        });
      });

      describe('When the Tesla token has been revoked', () => {
        let result: ConfigureTelemetryResult | null;

        beforeEach(async () => {
          jest.spyOn(service['logger'], 'warn').mockImplementation();
          mockAuthService.invalidateUserTokens.mockResolvedValue(undefined);
          mockAxiosInstance.delete.mockRejectedValueOnce({ isAxiosError: true, response: { data: { error: 'token revoked' }, status: 401 } });

          result = await applyPatch();
        });

        it('should fail', () => {
          expect(result).toBeNull();
        });

        it('should invalidate the tokens of the user', () => {
          expect(mockAuthService.invalidateUserTokens).toHaveBeenCalledWith(userId);
        });
      });
    });
  });

  describe('Token Revocation Handling', () => {
    beforeEach(() => {
      mockAuthService.invalidateUserTokens = jest.fn().mockResolvedValue(undefined);
    });

    describe('getVehicles with revoked token', () => {
      it('should call invalidateUserTokens when token is revoked', async () => {
        const userId = 'test-user-id';
        const revokedTokenError = {
          isAxiosError: true,
          response: {
            status: 401,
            data: { error: 'token revoked' },
          },
        };

        mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('revoked-token');
        mockAxiosInstance.get.mockRejectedValue(revokedTokenError);

        const loggerWarnSpy = jest
          .spyOn(service['logger'], 'warn')
          .mockImplementation();

        // We expect handleTokenRevocation to throw, so we catch it
        try {
          await service.getVehicles(userId);
        } catch {
          // Expected TokenRevokedException
        }

        expect(loggerWarnSpy).toHaveBeenCalledWith(
          expect.stringContaining('Detected revoked Tesla token')
        );
        expect(mockAuthService.invalidateUserTokens).toHaveBeenCalledWith(userId);

        loggerWarnSpy.mockRestore();
      });
    });

    describe('checkTelemetryConfig with revoked token', () => {
      it('should call invalidateUserTokens when token is revoked', async () => {
        const vin = 'VIN123';
        const userId = 'test-user-id';
        const revokedTokenError = {
          isAxiosError: true,
          response: {
            status: 401,
            data: { error: 'token revoked' },
          },
        };

        mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('revoked-token');
        mockAxiosInstance.get.mockRejectedValue(revokedTokenError);

        const loggerWarnSpy = jest
          .spyOn(service['logger'], 'warn')
          .mockImplementation();

        try {
          await service.checkTelemetryConfig(vin, userId);
        } catch {
          // Expected TokenRevokedException
        }

        expect(loggerWarnSpy).toHaveBeenCalledWith(
          expect.stringContaining('Detected revoked Tesla token')
        );
        expect(mockAuthService.invalidateUserTokens).toHaveBeenCalledWith(userId);

        loggerWarnSpy.mockRestore();
      });
    });

    describe('non-revoked 401 errors', () => {
      it('should NOT call invalidateUserTokens for generic 401 errors', async () => {
        const userId = 'test-user-id';
        const genericUnauthorizedError = {
          isAxiosError: true,
          response: {
            status: 401,
            data: { error: 'invalid credentials' },
          },
        };

        mockAccessTokenService.getAccessTokenForUserId.mockResolvedValue('valid-token');
        mockAxiosInstance.get.mockRejectedValue(genericUnauthorizedError);

        const loggerWarnSpy = jest
          .spyOn(service['logger'], 'warn')
          .mockImplementation();
        const loggerErrorSpy = jest
          .spyOn(service['logger'], 'error')
          .mockImplementation();

        await service.getVehicles(userId);

        expect(loggerWarnSpy).not.toHaveBeenCalledWith(
          expect.stringContaining('Detected revoked Tesla token')
        );
        expect(mockAuthService.invalidateUserTokens).not.toHaveBeenCalled();

        loggerWarnSpy.mockRestore();
        loggerErrorSpy.mockRestore();
      });
    });
  });

  describe('The deleteTelemetryConfigWithPartnerToken() method', () => {
    const fakeVin = 'TEST123456789';
    const fakePartnerToken = 'partner-token-123';

    describe('When deletion succeeds', () => {
      let result: { success: boolean; message: string };

      beforeEach(async () => {
        mockPartnerAuthService.getPartnerToken.mockResolvedValue(fakePartnerToken);
        mockAxiosInstance.delete.mockResolvedValue({ status: 200 });

        result = await service.deleteTelemetryConfigWithPartnerToken(fakeVin);
      });

      it('should get partner token', () => {
        expect(mockPartnerAuthService.getPartnerToken).toHaveBeenCalled();
      });

      it('should call Tesla API with correct parameters', () => {
        expect(mockAxiosInstance.delete).toHaveBeenCalledWith(
          `/api/1/vehicles/${fakeVin}/fleet_telemetry_config`,
          {
            headers: { Authorization: `Bearer ${fakePartnerToken}` },
          }
        );
      });

      it('should return success response', () => {
        expect(result).toStrictEqual({
          success: true,
          message: 'Telemetry configuration deleted successfully',
        });
      });
    });

    describe('When config does not exist', () => {
      let result: { success: boolean; message: string };

      beforeEach(async () => {
        const notFoundError = {
          isAxiosError: true,
          response: {
            status: 404,
            data: { error: 'not_found' },
          },
        };

        mockPartnerAuthService.getPartnerToken.mockResolvedValue(fakePartnerToken);
        mockAxiosInstance.delete.mockRejectedValue(notFoundError);

        result = await service.deleteTelemetryConfigWithPartnerToken(fakeVin);
      });

      it('should return success response with message', () => {
        expect(result).toStrictEqual({
          success: true,
          message: 'No telemetry configuration found (already deleted)',
        });
      });
    });

    describe('When deletion fails with non-404 error', () => {
      let result: { success: boolean; message: string };
      const expectedError = new Error('Network error');

      beforeEach(async () => {
        mockPartnerAuthService.getPartnerToken.mockResolvedValue(fakePartnerToken);
        mockAxiosInstance.delete.mockRejectedValue(expectedError);

        result = await service.deleteTelemetryConfigWithPartnerToken(fakeVin);
      });

      it('should return failure response', () => {
        expect(result).toStrictEqual({
          success: false,
          message: 'Error deleting telemetry configuration',
        });
      });
    });

    describe('When partner token retrieval fails', () => {
      const expectedError = new Error('Failed to get partner token');
      let result: { success: boolean; message: string };

      beforeEach(async () => {
        mockPartnerAuthService.getPartnerToken.mockRejectedValue(expectedError);

        result = await service.deleteTelemetryConfigWithPartnerToken(fakeVin);
      });

      it('should return failure response', () => {
        expect(result).toStrictEqual({
          success: false,
          message: 'Error deleting telemetry configuration',
        });
      });

      it('should not call Tesla API', () => {
        expect(mockAxiosInstance.delete).not.toHaveBeenCalled();
      });
    });
  });
});
