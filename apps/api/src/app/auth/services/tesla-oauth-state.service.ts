import { Injectable, Logger, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';

interface StatePayload {
  mobileRedirectUri?: string;
  nonce: string;
  type: 'oauth_state';
  userLocale: 'en' | 'fr';
}

@Injectable()
export class TeslaOAuthStateService implements OnModuleInit {
  private readonly logger = new Logger(TeslaOAuthStateService.name);

  constructor(private readonly jwtService: JwtService) {}

  public onModuleInit(): void {
    if (!process.env.JWT_OAUTH_STATE_SECRET) {
      throw new Error('JWT_OAUTH_STATE_SECRET environment variable is required');
    }
  }

  public sign(userLocale: 'en' | 'fr', mobileRedirectUri?: string): string {
    const payload: StatePayload = {
      mobileRedirectUri: this.resolveMobileRedirectUri(mobileRedirectUri),
      type: 'oauth_state',
      userLocale,
      nonce: crypto.randomBytes(16).toString('hex'),
    };

    return this.jwtService.sign(payload, {
      expiresIn: '5m',
      secret: process.env.JWT_OAUTH_STATE_SECRET,
    });
  }

  public verify(state: string): { userLocale: 'en' | 'fr' } {
    const decoded = this.decodeOrReject(state);

    if (decoded.type !== 'oauth_state') {
      this.logger.warn(`Invalid state token type: ${decoded.type}`);
      throw new UnauthorizedException('Invalid or expired state');
    }

    return { userLocale: decoded.userLocale || 'en' };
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

  private decodeOrReject(state: string): StatePayload {
    try {
      return this.jwtService.verify<StatePayload>(state, {
        algorithms: ['HS256'],
        secret: process.env.JWT_OAUTH_STATE_SECRET,
      });
    } catch {
      this.logger.warn('Invalid or expired state JWT');
      throw new UnauthorizedException('Invalid or expired state');
    }
  }

  private resolveMobileRedirectUri(mobileRedirectUri?: string): string | undefined {
    if (!mobileRedirectUri) {
      return undefined;
    }

    if (mobileRedirectUri === 'sentryguard://callback' || mobileRedirectUri === 'sentryguard://callback/') {
      return mobileRedirectUri;
    }

    if (process.env.NODE_ENV === 'production') {
      this.logger.warn(`Rejected mobile redirect URI in production: ${mobileRedirectUri}`);
      return undefined;
    }

    return this.resolveDevelopmentRedirectUri(mobileRedirectUri);
  }

  private resolveDevelopmentRedirectUri(mobileRedirectUri: string): string | undefined {
    const isExpoUri = mobileRedirectUri.startsWith('exp://');
    const isLocalUri = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+)(:\d+)?\//.test(mobileRedirectUri);

    if (isExpoUri || isLocalUri) {
      return mobileRedirectUri;
    }

    this.logger.warn(`Rejected mobile redirect URI: ${mobileRedirectUri}`);
    return undefined;
  }
}
