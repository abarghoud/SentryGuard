import {
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import axios from 'axios';
import * as crypto from 'crypto';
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

interface StatePayload {
  mobileRedirectUri?: string;
  type: 'oauth_state';
  userLocale: 'en' | 'fr';
  nonce: string;
}

@Injectable()
export class TeslaOAuthService implements OAuthProviderRequirements, OnModuleInit {
  private static readonly DEFAULT_TOKEN_EXPIRY_IN_SECONDS = 3600;

  private readonly logger = new Logger(TeslaOAuthService.name);
  private readonly teslaApi = axios.create({
    baseURL: resolveTeslaProxyBaseUrl(),
    httpsAgent: createTeslaProxyHttpsAgent(),
  });

  private readonly redirectUri: string;

  constructor(private readonly jwtService: JwtService) {
    const redirectUri = process.env.TESLA_REDIRECT_URI;

    if (!redirectUri) {
      throw new Error('TESLA_REDIRECT_URI environment variable is required');
    }

    this.redirectUri = redirectUri;
  }

  onModuleInit(): void {
    if (!process.env.JWT_OAUTH_STATE_SECRET) {
      throw new Error(
        'JWT_OAUTH_STATE_SECRET environment variable is required'
      );
    }
  }

  generateLoginUrl(
    userLocale: 'en' | 'fr' = 'en',
    mobileRedirectUri?: string
  ): { url: string; state: string } {
    const clientId = process.env.TESLA_CLIENT_ID;
    if (!clientId) {
      throw new Error('TESLA_CLIENT_ID not defined');
    }

    const state = this.createSignedState(userLocale, mobileRedirectUri);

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

    const state = this.createSignedState(userLocale, mobileRedirectUri);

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
    const validatedState = this.validateOAuthState(state);
    const tokens = await this.exchangeCodeForTokens(code);
    const profile = await this.fetchUserProfile(tokens.access_token);

    return { tokens, profile, userLocale: validatedState.userLocale, mobileRedirectUri: validatedState.mobileRedirectUri };
  }

  public findMobileRedirectUri(state: string): string | undefined {
    try {
      const decoded = this.jwtService.verify<StatePayload>(state, {
        algorithms: ['HS256'],
        ignoreExpiration: true,
        secret: process.env.JWT_OAUTH_STATE_SECRET,
      });

      return decoded.type === 'oauth_state' ? this.resolveMobileRedirectUri(decoded.mobileRedirectUri) : undefined;
    } catch {
      return undefined;
    }
  }

  private validateOAuthState(state: string): { mobileRedirectUri?: string; userLocale: 'en' | 'fr' } {
    try {
      const secret = process.env.JWT_OAUTH_STATE_SECRET;

      const decoded = this.jwtService.verify<StatePayload>(state, {
        algorithms: ['HS256'],
        secret,
      });

      if (decoded.type !== 'oauth_state') {
        this.logger.warn(`Invalid state token type: ${decoded.type}`);
        throw new UnauthorizedException('Invalid or expired state');
      }

      return {
        mobileRedirectUri: this.resolveMobileRedirectUri(decoded.mobileRedirectUri),
        userLocale: decoded.userLocale || 'en',
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      this.logger.warn('Invalid or expired state JWT');
      throw new UnauthorizedException('Invalid or expired state');
    }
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

  private createSignedState(userLocale: 'en' | 'fr', mobileRedirectUri?: string): string {
    const payload: StatePayload = {
      mobileRedirectUri: this.resolveMobileRedirectUri(mobileRedirectUri),
      type: 'oauth_state',
      userLocale,
      nonce: crypto.randomBytes(16).toString('hex'),
    };

    const secret = process.env.JWT_OAUTH_STATE_SECRET;

    return this.jwtService.sign(payload, {
      expiresIn: '5m',
      secret,
    });
  }

  private resolveMobileRedirectUri(mobileRedirectUri?: string): string | undefined {
    if (!mobileRedirectUri) {
      return undefined;
    }

    if (mobileRedirectUri === 'sentryguard://callback' || mobileRedirectUri === 'sentryguard://callback/') {
      return mobileRedirectUri;
    }

    const isProduction = process.env.NODE_ENV === 'production';

    if (isProduction) {
      this.logger.warn(`Rejected mobile redirect URI in production: ${mobileRedirectUri}`);
      return undefined;
    }

    if (mobileRedirectUri.startsWith('exp://')) {
      return mobileRedirectUri;
    }

    if (/^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+)(:\d+)?\//.test(mobileRedirectUri)) {
      return mobileRedirectUri;
    }

    this.logger.warn(`Rejected mobile redirect URI: ${mobileRedirectUri}`);
    return undefined;
  }
}
