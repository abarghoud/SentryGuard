import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { decode } from 'jsonwebtoken';
import { Repository } from 'typeorm';
import { User } from '../../../entities/user.entity';
import { decrypt } from '../../../common/utils/crypto.util';
import {
  TeslaTokenRefreshService,
  RefreshResult,
} from './tesla-token-refresh.service';
import { TeslaScopes } from '@sentryguard/beta-domain';

@Injectable()
export class AccessTokenService {
  private readonly logger = new Logger(AccessTokenService.name);
  private readonly refreshesInFlight = new Map<string, Promise<RefreshResult>>();

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly teslaTokenRefreshService: TeslaTokenRefreshService
  ) { }

  public async getAccessTokenForUserId(userId: string): Promise<string | null> {
    const user = await this.userRepository.findOne({ where: { userId } });

    if (!user) {
      this.logger.warn(`No user found: ${userId}`);
      return null;
    }

    const now = new Date();
    if (now > user.expires_at) {
      this.logger.warn(`Tesla token expired for user: ${userId}`);

      const refreshResult = await this.refreshOncePerUser(userId);

      if (
        refreshResult !== RefreshResult.Success &&
        refreshResult !== RefreshResult.AlreadyRefreshed
      ) {
        return null;
      }

      const refreshedUser = await this.userRepository.findOne({
        where: { userId },
      });

      if (!refreshedUser) {
        return null;
      }

      return this.decryptAccessTokenSafely(refreshedUser);
    }

    return this.decryptAccessTokenSafely(user);
  }

  public async hasVehicleCommandsScope(userId: string): Promise<boolean> {
    const token = await this.getAccessTokenForUserId(userId);

    if (!token) {
      return false;
    }

    return this.includesVehicleCommandsScope(token);
  }

  public includesVehicleCommandsScope(token: string): boolean {
    const decodedToken = decode(token) as Record<string, unknown> | null;

    if (!decodedToken || !Array.isArray(decodedToken.scp)) {
      return false;
    }

    return decodedToken.scp.includes(TeslaScopes.VEHICLE_CMDS);
  }

  private refreshOncePerUser(userId: string): Promise<RefreshResult> {
    const refreshInFlight = this.refreshesInFlight.get(userId);

    if (refreshInFlight) {
      return refreshInFlight;
    }

    const refresh = this.refreshThenRelease(userId);
    this.refreshesInFlight.set(userId, refresh);
    return refresh;
  }

  private async refreshThenRelease(userId: string): Promise<RefreshResult> {
    try {
      return await this.teslaTokenRefreshService.refreshTokenForUser(userId);
    } finally {
      this.refreshesInFlight.delete(userId);
    }
  }

  private decryptAccessTokenSafely(user: User): string | null {
    try {
      return decrypt(user.access_token);
    } catch {
      this.logger.error(`Failed to decrypt token for user: ${user.userId}`);
      return null;
    }
  }
}