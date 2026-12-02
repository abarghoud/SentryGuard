import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { And, Or, Repository, IsNull, LessThanOrEqual, MoreThan, DataSource, EntityManager } from 'typeorm';
import { User } from '../../../entities/user.entity';
import { UserSession } from '../../../entities/user-session.entity';
import { encrypt, decrypt } from '../../../common/utils/crypto.util';
import { MailingService } from '../../mailing/services/mailing.service';
import { TeslaTokenRejectedError } from '../errors/tesla-token-rejected.error';
import { teslaTokenEndpointRequirementsSymbol } from '../interfaces/tesla-token-endpoint.requirements';
import type {
  TeslaTokenEndpointRequirements,
  TeslaTokenResponse,
} from '../interfaces/tesla-token-endpoint.requirements';

export const REFRESH_TOKEN_LIFETIME_DAYS = 90;

const REFRESH_TOKEN_EXPIRATION_BUFFER_DAYS = 7;

export enum RefreshResult {
  Success = 'Success',
  AlreadyRefreshed = 'AlreadyRefreshed',
  AuthenticationExpired = 'AuthenticationExpired',
  TransientFailure = 'TransientFailure',
}

interface RefreshOutcome {
  disconnectedUser: User | null;
  result: RefreshResult;
}

@Injectable()
export class TeslaTokenRefreshService {
  private readonly logger = new Logger(TeslaTokenRefreshService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly mailingService: MailingService,
    @Inject(teslaTokenEndpointRequirementsSymbol)
    private readonly teslaTokenEndpoint: TeslaTokenEndpointRequirements
  ) {}

  public async findUsersWithExpiringRefreshTokens(): Promise<Pick<User, 'userId'>[]> {
    const now = new Date();
    const bufferDate = new Date();
    bufferDate.setDate(bufferDate.getDate() + REFRESH_TOKEN_EXPIRATION_BUFFER_DAYS);

    const expiringWithinBuffer = And(MoreThan(now), LessThanOrEqual(bufferDate));
    const notYetSet = IsNull();

    return this.userRepository.find({
      where: {
        refresh_token_expires_at: Or(expiringWithinBuffer, notYetSet),
        token_revoked_at: IsNull(),
      },
      select: {
        userId: true
      },
    });
  }

  public async refreshTokenForUser(userId: string): Promise<RefreshResult> {
    try {
      const { disconnectedUser, result } = await this.dataSource.transaction((manager) => this.refreshWithinTransaction(manager, userId));

      if (disconnectedUser?.email) {
        void this.sendDisconnectedEmail(disconnectedUser.email, disconnectedUser);
      }

      return result;
    } catch (error) {
      return this.logTransactionFailure(userId, error);
    }
  }

  private logTransactionFailure(userId: string, error: unknown): RefreshResult {
    const errorMessage = error instanceof Error ? error.message : String(error);
    this.logger.error(`Failed to refresh token in transaction for user ${userId}: ${errorMessage}`);

    return RefreshResult.TransientFailure;
  }

  private async refreshWithinTransaction(manager: EntityManager, userId: string): Promise<RefreshOutcome> {
    const user = await manager.findOne(User, {
      where: { userId },
      lock: { mode: 'for_no_key_update' },
    });

    if (!user) {
      this.logger.warn(`User not found: ${userId}`);
      return this.buildOutcome(RefreshResult.TransientFailure);
    }

    return this.refreshLockedUser(manager, user);
  }

  private async refreshLockedUser(manager: EntityManager, user: User): Promise<RefreshOutcome> {
    const validationResult = this.validateUserForRefresh(user);

    if (validationResult !== RefreshResult.Success) {
      return this.buildOutcome(validationResult);
    }

    const decryptedRefreshToken = this.decryptRefreshTokenSafely(user);

    if (!decryptedRefreshToken) {
      return this.buildOutcome(RefreshResult.TransientFailure);
    }

    return this.executeRefreshWithTesla(manager, user, decryptedRefreshToken);
  }

  private buildOutcome(result: RefreshResult, disconnectedUser: User | null = null): RefreshOutcome {
    return { disconnectedUser, result };
  }

  private validateUserForRefresh(user: User): RefreshResult {
    if (user.token_revoked_at) {
      this.logger.warn(`Skipping revoked user: ${user.userId}`);
      return RefreshResult.AuthenticationExpired;
    }

    if (this.isRefreshTokenExpired(user)) {
      this.logger.warn(`Refresh token expired for user: ${user.userId}`);
      return RefreshResult.AuthenticationExpired;
    }

    if (user.expires_at && new Date() < user.expires_at) {
      this.logger.debug(`Token already refreshed by another request for user: ${user.userId}`);
      return RefreshResult.AlreadyRefreshed;
    }

    return RefreshResult.Success;
  }

  private async executeRefreshWithTesla(
    manager: EntityManager,
    user: User,
    decryptedRefreshToken: string
  ): Promise<RefreshOutcome> {
    try {
      const teslaResponse = await this.teslaTokenEndpoint.requestTokenRefresh(decryptedRefreshToken);
      await this.persistRefreshedTokens(manager, user.userId, teslaResponse);

      this.logger.log(`Token refreshed successfully for user: ${user.userId}`);
      return this.buildOutcome(RefreshResult.Success);
    } catch (error) {
      return this.handleTokenRefreshFailure(manager, user, error);
    }
  }

  private async handleTokenRefreshFailure(
    manager: EntityManager,
    user: User,
    error: unknown
  ): Promise<RefreshOutcome> {
    if (error instanceof TeslaTokenRejectedError) {
      this.logger.warn(`Authentication expired for user ${user.userId}, invalidating tokens`);
      await this.invalidateUserTokens(manager, user.userId);
      return this.buildOutcome(RefreshResult.AuthenticationExpired, user);
    }

    const errorMessage = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Transient failure refreshing token for user ${user.userId}: ${errorMessage}`);
    return this.buildOutcome(RefreshResult.TransientFailure);
  }

  private async persistRefreshedTokens(
    manager: EntityManager,
    userId: string,
    response: TeslaTokenResponse
  ): Promise<void> {
    const encryptedAccessToken = encrypt(response.access_token);
    const encryptedRefreshToken = encrypt(response.refresh_token);

    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + (response.expires_in || 3600));

    const now = new Date();
    const refreshTokenExpiresAt = new Date();
    refreshTokenExpiresAt.setDate(refreshTokenExpiresAt.getDate() + REFRESH_TOKEN_LIFETIME_DAYS);

    await manager.update(User, { userId }, {
      access_token: encryptedAccessToken,
      refresh_token: encryptedRefreshToken,
      expires_at: expiresAt,
      refresh_token_updated_at: now,
      refresh_token_expires_at: refreshTokenExpiresAt,
      token_revoked_at: null as unknown as Date,
    });
  }

  private async invalidateUserTokens(manager: EntityManager, userId: string): Promise<void> {
    await manager.update(User, { userId }, {
      token_revoked_at: new Date(),
    });
    await manager.update(UserSession, { userId, revoked_at: IsNull() }, {
      revoked_at: new Date(),
    });
  }

  private async sendDisconnectedEmail(email: string, user: User): Promise<void> {
    try {
      await this.mailingService.sendTeslaDisconnectedEmail(email, user.preferred_language, {
        name: user.full_name || '',
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to send token revoked email to ${email}: ${errorMessage}`);
    }
  }

  private isRefreshTokenExpired(user: User): boolean {
    if (!user.refresh_token_expires_at) {
      return false;
    }

    return new Date() > user.refresh_token_expires_at;
  }

  private decryptRefreshTokenSafely(user: User): string | null {
    try {
      return decrypt(user.refresh_token);
    } catch (error) {
      this.logger.error(
        `Failed to decrypt refresh token for user: ${user.userId}`
      );
      return null;
    }
  }
}
