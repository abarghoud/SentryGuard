import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosError, AxiosInstance } from 'axios';
import { AccessTokenService } from '../../auth/services/access-token.service';
import {
  createTeslaProxyHttpsAgent,
  resolveTeslaProxyBaseUrl,
} from '../../../common/utils/tesla-proxy-agent.util';
import { TESLA_COMMAND_HTTP_TIMEOUT_MS } from '../../../config/tesla-http-timeout.config';
import { isAxiosError } from '../telemetry-config.helpers';

const MAX_LOGGED_RESPONSE_BODY_LENGTH = 500;

interface TeslaCommandResponse {
  success: boolean;
  message?: string;
}

interface VehicleCommandRequest {
  accessToken: string;
  body?: Record<string, unknown>;
  command: string;
  userId: string;
  vin: string;
}

@Injectable()
export class TeslaVehicleCommandService {
  private readonly logger = new Logger(TeslaVehicleCommandService.name);

  private readonly teslaApi: AxiosInstance = axios.create({
    baseURL: resolveTeslaProxyBaseUrl(),
    httpsAgent: createTeslaProxyHttpsAgent(),
    timeout: TESLA_COMMAND_HTTP_TIMEOUT_MS,
  });

  constructor(
    private readonly accessTokenService: AccessTokenService,
  ) {}

  public async honkHorn(vin: string, userId: string): Promise<TeslaCommandResponse> {
    return this.sendVehicleCommand(vin, userId, 'honk_horn');
  }

  public async remoteBoombox(vin: string, userId: string, sound: number): Promise<TeslaCommandResponse> {
    return this.sendVehicleCommand(vin, userId, 'remote_boombox', { sound });
  }

  public async setSentryMode(vin: string, userId: string, on: boolean): Promise<TeslaCommandResponse> {
    return this.sendVehicleCommand(vin, userId, 'set_sentry_mode', { on });
  }

  private async sendVehicleCommand(
    vin: string,
    userId: string,
    command: string,
    body?: Record<string, unknown>,
  ): Promise<TeslaCommandResponse> {
    try {
      const accessToken = await this.accessTokenService.getAccessTokenForUserId(userId);

      return accessToken
        ? await this.sendWithScopedToken({ accessToken, body, command, userId, vin })
        : this.refuseCommand(`No access token for user ${userId}`, 'No access token available');
    } catch (error: unknown) {
      return this.reportCommandFailure(vin, command, error);
    }
  }

  private async sendWithScopedToken(request: VehicleCommandRequest): Promise<TeslaCommandResponse> {
    if (!this.accessTokenService.includesVehicleCommandsScope(request.accessToken)) {
      return this.refuseCommand(`User ${request.userId} lacks vehicle_cmds scope`, 'Missing vehicle_cmds scope');
    }

    return this.postCommand(request);
  }

  private async postCommand({ accessToken, body, command, userId, vin }: VehicleCommandRequest): Promise<TeslaCommandResponse> {
    const response = await this.teslaApi.post(
      `/api/1/vehicles/${vin}/command/${command}`,
      body ?? {},
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );

    this.logger.log(`[VEHICLE_COMMAND] ${command} sent for VIN ${vin} (user: ${userId})`);
    return { success: response.data?.response ?? true };
  }

  private refuseCommand(reason: string, message: string): TeslaCommandResponse {
    this.logger.warn(`[VEHICLE_COMMAND] ${reason}`);
    return { success: false, message };
  }

  private reportCommandFailure(vin: string, command: string, error: unknown): TeslaCommandResponse {
    const errorDetails = this.describeCommandFailure(error);
    this.logger.error(`[VEHICLE_COMMAND] Failed to send ${command} for VIN ${vin}: ${errorDetails}`);
    return { success: false, message: errorDetails };
  }

  private describeCommandFailure(error: unknown): string {
    if (!isAxiosError(error)) {
      return error instanceof Error ? error.message : String(error);
    }

    const axiosError = error as AxiosError;

    return [axiosError.message, ...this.buildAxiosFailureDetails(axiosError)].join(' | ');
  }

  private buildAxiosFailureDetails(axiosError: AxiosError): string[] {
    const details: string[] = [];
    const status = axiosError.response?.status;
    const body = this.serializeResponseBody(axiosError.response?.data);

    if (status) {
      details.push(`status=${status}`);
    }

    if (body) {
      details.push(`body=${body}`);
    }

    if (!axiosError.response && axiosError.code) {
      details.push(`code=${axiosError.code}`);
    }

    return details;
  }

  private serializeResponseBody(data: unknown): string {
    if (data === undefined || data === null || data === '') {
      return '';
    }

    const serialized = typeof data === 'string' ? data : this.stringifySafely(data);

    return serialized.slice(0, MAX_LOGGED_RESPONSE_BODY_LENGTH);
  }

  private stringifySafely(data: unknown): string {
    try {
      return JSON.stringify(data) ?? String(data);
    } catch {
      return String(data);
    }
  }
}