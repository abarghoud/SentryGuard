import { Controller, Get, Query, Logger, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthService } from './auth.service';
import { LoginCallbackError } from './enums/login-callback-error.enum';
import { ThrottleOptions } from '../../config/throttle.config';
import { MissingPermissionsException } from '../../common/exceptions/missing-permissions.exception';
import { UserNotApprovedException } from '../../common/exceptions/user-not-approved.exception';

interface CallbackFailure {
  mobileQuery: string;
  webPath: string;
}

@Controller('callback')
export class CallbackController {
  private readonly logger = new Logger(CallbackController.name);

  constructor(private readonly authService: AuthService) {}

  @Throttle(ThrottleOptions.publicSensitive())
  @Get('auth')
  async handleTeslaCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('locale') locale: string,
    @Query('issuer') issuer: string,
    @Query('error') error: string,
    @Query('error_description') errorDescription: string,
    @Res() res: Response
  ): Promise<void> {
    this.logger.log('🔄 Receiving Tesla OAuth callback');
    this.logger.log(`📝 Locale: ${locale}, Issuer: ${issuer}`);

    if (error) {
      this.logger.log(`ℹ️ Tesla OAuth returned an error: ${error} - ${errorDescription}`);
      this.redirectAfterFailure(res, state, this.describeTeslaError(error, errorDescription));
      return;
    }

    if (!code || !state) {
      this.logger.error('❌ Missing code or state in callback');
      this.redirectAfterFailure(res, state, this.describeMissingParameters());
      return;
    }

    await this.authenticate(code, state, res);
  }

  private async authenticate(code: string, state: string, res: Response): Promise<void> {
    try {
      const { jwt, mobileRedirectUri, userId } = await this.authService.exchangeCodeForTokens(code, state);

      this.logger.log(`✅ Authentication successful for user: ${userId}`);
      this.redirectAfterSuccess(res, jwt, mobileRedirectUri);
    } catch (exception: unknown) {
      this.logAuthenticationFailure(exception);
      this.redirectAfterFailure(res, state, this.describeAuthenticationFailure(exception));
    }
  }

  private redirectAfterSuccess(res: Response, jwt: string, mobileRedirectUri?: string): void {
    if (mobileRedirectUri) {
      res.redirect(`${mobileRedirectUri}#token=${encodeURIComponent(jwt)}`);
      return;
    }

    res.cookie('sentryguard_temp_token', jwt, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/auth/session',
      maxAge: 60 * 1000,
    });
    res.redirect(`${this.getWebappUrl()}/callback`);
  }

  private redirectAfterFailure(res: Response, state: string, failure: CallbackFailure): void {
    const mobileRedirectUri = this.authService.findMobileRedirectUri(state);

    if (mobileRedirectUri) {
      this.logger.log('↩️ Redirecting the login error back to the mobile app');
      res.redirect(`${mobileRedirectUri}?${failure.mobileQuery}`);
      return;
    }

    res.redirect(`${this.getWebappUrl()}${failure.webPath}`);
  }

  private describeTeslaError(error: string, errorDescription: string): CallbackFailure {
    const params = new URLSearchParams({ error });

    if (errorDescription) {
      params.set('error_description', errorDescription);
    }

    return { mobileQuery: params.toString(), webPath: `/callback?${params.toString()}` };
  }

  private describeMissingParameters(): CallbackFailure {
    const query = this.buildErrorQuery(LoginCallbackError.MissingParameters);

    return { mobileQuery: query, webPath: `/callback?${query}` };
  }

  private describeAuthenticationFailure(exception: unknown): CallbackFailure {
    if (exception instanceof UserNotApprovedException) {
      return this.describeUnapprovedUser(exception.email);
    }

    if (exception instanceof MissingPermissionsException) {
      return this.describeMissingPermissions(exception);
    }

    return this.describeUnexpectedFailure(this.extractErrorMessage(exception));
  }

  private describeUnapprovedUser(email: string): CallbackFailure {
    return {
      mobileQuery: this.buildErrorQuery(LoginCallbackError.UserNotApproved),
      webPath: `/waitlist?email=${encodeURIComponent(email)}`,
    };
  }

  private describeMissingPermissions(exception: MissingPermissionsException): CallbackFailure {
    const mobileParams = new URLSearchParams({
      error: LoginCallbackError.MissingPermissions,
      missing: exception.missingScopes.join(','),
    });

    return { mobileQuery: mobileParams.toString(), webPath: `/callback?error=${encodeURIComponent(exception.message)}` };
  }

  private describeUnexpectedFailure(errorMessage: string): CallbackFailure {
    return {
      mobileQuery: this.buildErrorQuery(LoginCallbackError.AuthenticationFailed),
      webPath: `/callback?error=${encodeURIComponent(errorMessage)}`,
    };
  }

  private logAuthenticationFailure(exception: unknown): void {
    if (exception instanceof UserNotApprovedException) {
      this.logger.log(`User added to waitlist: ${exception.email}`);
      return;
    }

    if (!(exception instanceof MissingPermissionsException)) {
      this.logger.error('❌ Error processing callback:', this.extractErrorMessage(exception));
    }
  }

  private buildErrorQuery(error: LoginCallbackError): string {
    return new URLSearchParams({ error }).toString();
  }

  private extractErrorMessage(exception: unknown): string {
    return exception instanceof Error ? exception.message : 'Unknown error';
  }

  private getWebappUrl(): string {
    return process.env.WEBAPP_URL || 'http://localhost:4200';
  }
}
