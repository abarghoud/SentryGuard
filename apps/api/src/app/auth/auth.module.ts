import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule, type JwtSignOptions } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { CallbackController } from './callback.controller';
import { AuthService } from './auth.service';
import { TeslaOAuthService } from './services/tesla-oauth.service';
import { TeslaOAuthStateService } from './services/tesla-oauth-state.service';
import { oauthProviderRequirementsSymbol } from './interfaces/oauth-provider.requirements';
import { UserRegistrationService } from './services/user-registration.service';
import { AccessTokenService } from './services/access-token.service';
import { TeslaPartnerAuthService } from './tesla-partner-auth.service';
import { TeslaTokenRefreshService } from './services/tesla-token-refresh.service';
import { TeslaTokenEndpointService } from './services/tesla-token-endpoint.service';
import { teslaTokenEndpointRequirementsSymbol } from './interfaces/tesla-token-endpoint.requirements';
import { TeslaTokenRefreshSchedulerService } from './services/tesla-token-refresh-scheduler.service';
import { DistributedLockService } from '../../common/services/distributed-lock.service';
import { JwtStrategy } from './jwt.strategy';
import { User } from '../../entities/user.entity';
import { UserSession } from '../../entities/user-session.entity';
import { WaitlistModule } from '../waitlist/waitlist.module';
import { MailingModule } from '../mailing/mailing.module';
import { UserSessionService } from './services/user-session.service';

const jwtSecret = process.env.JWT_SECRET;
const jwtExpiresIn = (process.env.JWT_EXPIRATION || '1d') as JwtSignOptions['expiresIn'];

if (!jwtSecret) {
  throw new Error(
    'JWT_SECRET must be defined and strong; generate a random 32+ char secret.'
  );
}

@Module({
  imports: [
    TypeOrmModule.forFeature([User, UserSession]),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({
      secret: jwtSecret,
      signOptions: {
        expiresIn: jwtExpiresIn,
        algorithm: 'HS256',
      },
    }),
    WaitlistModule,
    MailingModule,
  ],
  controllers: [AuthController, CallbackController],
  providers: [
    AuthService,
    TeslaOAuthStateService,
    TeslaOAuthService,
    {
      provide: oauthProviderRequirementsSymbol,
      useExisting: TeslaOAuthService,
    },
    UserRegistrationService,
    AccessTokenService,
    TeslaPartnerAuthService,
    TeslaTokenRefreshService,
    {
      provide: teslaTokenEndpointRequirementsSymbol,
      useClass: TeslaTokenEndpointService,
    },
    TeslaTokenRefreshSchedulerService,
    DistributedLockService,
    JwtStrategy,
    UserSessionService,
  ],
  exports: [
    AuthService,
    AccessTokenService,
    TeslaPartnerAuthService,
    TeslaTokenRefreshService,
    JwtStrategy,
    PassportModule,
    UserSessionService,
  ],
})
export class AuthModule {}
