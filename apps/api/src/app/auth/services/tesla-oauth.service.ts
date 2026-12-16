import {
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import axios from 'axios';
import { decode } from 'jsonwebtoken';
import { TeslaScopes } from '@sentryguard/beta-domain';
import { normalizeTeslaLocale } from '../../../common/utils/language.util';
import {
  createTeslaProxyHttpsAgent,
  resolveTeslaProxyBaseUrl,
} from '../../../common/utils/tesla-proxy-agent.util';
import { MissingPermissionsException } from '../../../common/exceptions/missing-permissions.exception';
import {
  OAuthProviderRequirements,
  OAuthAuthenticationResult,
  OAuthTokensResponse,
  OAuthUserProfile,
} from '../interfaces/oauth-provider.requirements';
import { TeslaOAuthStateService } from './tesla-oauth-state.service';

@Injectable()
export class TeslaOAuthService implements OAuthProviderRequirements {
  private static readonly DEFAULT_TOKEN_EXPIRY_IN_SECONDS = 3600;

  private readonly logger = new Logger(TeslaOAuthService.name);
  private readonly teslaApi = axios.create({
    baseURL: resolveTeslaProxyBaseUrl(),
    httpsAgent: createTeslaProxyHttpsAgent(),
  });

  private readonly redirectUri: string;

  constructor(private readonly oauthState: TeslaOAuthStateService) {
    const redirectUri = process.env.TESLA_REDIRECT_URI;

    if (!redirectUri) {
      throw new Error('TESLA_REDIRECT_URI environment variable is required');
    }

    this.redirectUri = redirectUri;
  }

  generateLoginUrl(
    userLocale: 'en' | 'fr' = 'en',
    mobileRedirectUri?: string
  ): { url: string; state: string } {
    const clientId = process.env.TESLA_CLIENT_ID;
    if (!clientId) {
      throw new Error('TESLA_CLIENT_ID not defined');
    }

    const state = this.oauthState.sign(userLocale, mobileRedirectUri);

    const params = new URLSearchParams({
      client_id: clientId,
      locale: normalizeTeslaLocale(userLocale),
      prompt: 'login',
      redirect_uri: this.redirectUri,
      response_type: 'code',
      show_keypair_step: 'true',
      scope: `${TeslaScopes.OPENID} ${TeslaScopes.VEHICLE_DEVICE_DATA} ${TeslaScopes.VEHICLE_CMDS} ${TeslaScopes.OFFLINE_ACCESS} ${TeslaScopes.USER_DATA}`,
      state: state,
    });

    const url = `https://auth.tesla.com/oauth2/v3/authorize?${params.toString()}`;

    this.logger.log(`Login URL generated with locale: ${userLocale}`);
    return { url, state };
  }

  generateScopeChangeUrl(
    userLocale: 'en' | 'fr' = 'en',
    missingScopes?: TeslaScopes[],
    mobileRedirectUri?: string
  ): { url: string; state: string } {
    const clientId = process.env.TESLA_CLIENT_ID;
    if (!clientId) {
      throw new Error('TESLA_CLIENT_ID not defined');
    }

    const state = this.oauthState.sign(userLocale, mobileRedirectUri);

    const baseScopes = [
      TeslaScopes.OPENID,
      TeslaScopes.VEHICLE_DEVICE_DATA,
      TeslaScopes.OFFLINE_ACCESS,
      TeslaScopes.USER_DATA,
    ];
    const allScopes = new Set(baseScopes);
    if (missingScopes) {
      missingScopes.forEach(missingScope => allScopes.add(missingScope));
    }

    const params = new URLSearchParams({
      client_id: clientId,
      locale: normalizeTeslaLocale(userLocale),
      prompt_missing_scopes: 'true',
      redirect_uri: this.redirectUri,
      response_type: 'code',
      show_keypair_step: 'true',
      scope: Array.from(allScopes).join(' '),
      state: state,
    });

    const url = `https://auth.tesla.com/oauth2/v3/authorize?${params.toString()}`;

    this.logger.log(
      `Scope change URL generated with locale: ${userLocale}${missingScopes ? ` (missing: ${missingScopes.join(', ')})` : ''}`
    );
    return { url, state };
  }

  async authenticateWithCode(
    code: string,
    state: string
  ): Promise<OAuthAuthenticationResult> {
    const validatedState = this.oauthState.verify(state);
    const tokens = await this.exchangeCodeForTokens(code);
    const profile = await this.fetchUserProfile(tokens.access_token);

    return { tokens, profile, userLocale: validatedState.userLocale };
  }

  public findMobileRedirectUri(state: string): string | undefined {
    return this.oauthState.findMobileRedirectUri(state);
  }

  private async exchangeCodeForTokens(
    code: string
  ): Promise<OAuthTokensResponse> {
    const clientId = process.env.TESLA_CLIENT_ID;
    const clientSecret = process.env.TESLA_CLIENT_SECRET;
    const audience =
      process.env.TESLA_AUDIENCE ||
      'https://fleet-api.prd.na.vn.cloud.tesla.com';
    if (!clientId || !clientSecret) {
      throw new Error('TESLA_CLIENT_ID or TESLA_CLIENT_SECRET not defined');
    }

    this.logger.log('Exchanging authorization code for tokens...');

    const response = await axios.post(
      'https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token',
      new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code: code,
        audience: audience,
        redirect_uri: this.redirectUri,
      }),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      }
    );

    const { access_token, refresh_token, expires_in } = response.data;

    this.validateJwtScopes(access_token);

    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + (expires_in || TeslaOAuthService.DEFAULT_TOKEN_EXPIRY_IN_SECONDS));

    this.logger.log(`Tesla token expiration: ${expiresAt.toISOString()}`);

    return { access_token, refresh_token, expires_in, expiresAt };
  }

  private validateJwtScopes(accessToken: string): void {
    const decodedToken = decode(accessToken) as Record<string, unknown> | null;
    if (!decodedToken || !decodedToken.scp) {
      throw new UnauthorizedException(
        'Invalid JWT token: missing scopes'
      );
    }

    const requiredScopes = [
      TeslaScopes.OPENID,
      TeslaScopes.VEHICLE_DEVICE_DATA,
      TeslaScopes.OFFLINE_ACCESS,
      TeslaScopes.USER_DATA,
    ];
    const tokenScopes = decodedToken.scp as string[];
    const missingScopes = requiredScopes.filter(
      (scope) => !tokenScopes.includes(scope)
    );

    if (missingScopes.length > 0) {
      this.logger.warn(
        `Missing required scopes: ${missingScopes.join(', ')}`
      );
      throw new MissingPermissionsException(missingScopes);
    }

    this.logger.log(`JWT scopes validated: ${tokenScopes.join(', ')}`);
  }

  private async fetchUserProfile(
    accessToken: string
  ): Promise<OAuthUserProfile> {
    try {
      const response = await this.teslaApi.get('/api/1/users/me', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      return response.data.response || response.data;
    } catch (error: unknown) {
      const errorData = (error as { response?: { data?: unknown } })?.response?.data;
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      this.logger.error('Error retrieving profile:', errorData || errorMessage);
      throw new Error('Unable to retrieve user profile');
    }
  }
}
