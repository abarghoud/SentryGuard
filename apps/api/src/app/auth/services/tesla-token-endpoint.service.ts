import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS } from '../../../config/tesla-http-timeout.config';
import { TeslaTokenRejectedError } from '../errors/tesla-token-rejected.error';
import {
  TeslaTokenEndpointRequirements,
  TeslaTokenResponse,
} from '../interfaces/tesla-token-endpoint.requirements';

const TESLA_TOKEN_ENDPOINT = 'https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token';

interface TeslaTokenErrorResponse {
  response?: {
    data?: { error?: string };
    status?: number;
  };
}

@Injectable()
export class TeslaTokenEndpointService implements TeslaTokenEndpointRequirements {
  public async requestTokenRefresh(refreshToken: string): Promise<TeslaTokenResponse> {
    try {
      const response = await axios.post<TeslaTokenResponse>(TESLA_TOKEN_ENDPOINT, this.buildRefreshForm(refreshToken), {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: TESLA_TOKEN_REFRESH_HTTP_TIMEOUT_MS,
      });

      return response.data;
    } catch (error) {
      throw this.isRejectedGrant(error) ? new TeslaTokenRejectedError() : error;
    }
  }

  private buildRefreshForm(refreshToken: string): URLSearchParams {
    return new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: this.readClientId(),
      refresh_token: refreshToken,
    });
  }

  private readClientId(): string {
    const clientId = process.env.TESLA_CLIENT_ID;

    if (!clientId) {
      throw new Error('TESLA_CLIENT_ID not defined');
    }

    return clientId;
  }

  private isRejectedGrant(error: unknown): boolean {
    const response = (error as TeslaTokenErrorResponse | null)?.response;

    return response?.status === 401 || (response?.status === 400 && response.data?.error === 'invalid_grant');
  }
}
