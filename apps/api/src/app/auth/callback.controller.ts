import { Controller, Get, Inject, Query, Logger, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthService } from './auth.service';
import type { OAuthProviderRequirements } from './interfaces/oauth-provider.requirements';
import { oauthProviderRequirementsSymbol } from './interfaces/oauth-provider.requirements';
import { LoginCallbackError } from './enums/login-callback-error.enum';
import { ThrottleOptions } from '../../config/throttle.config';
import { MissingPermissionsException } from '../../common/exceptions/missing-permissions.exception';
import { UserNotApprovedException } from '../../common/exceptions/user-not-approved.exception';

@Controller('callback')
export class CallbackController {
  private readonly logger = new Logger(CallbackController.name);

  constructor(
    private readonly authService: AuthService,
    @Inject(oauthProviderRequirementsSymbol)
    private readonly oauthProvider: OAuthProviderRequirements
  ) {}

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

    const mobileRedirectUri = this.oauthProvider.findMobileRedirectUri(state);

    if (!mobileRedirectUri) {
      this.logger.warn('⚠️ Tesla OAuth callback without a mobile app redirect, sending the browser to the app download page');
      res.redirect(`${this.getWebappUrl()}/download`);
      return;
    }

    if (error) {
      this.logger.log(`ℹ️ Tesla OAuth returned an error: ${error} - ${errorDescription}`);
      this.redirectToApp(res, mobileRedirectUri, this.buildTeslaErrorQuery(error, errorDescription));
      return;
    }

    if (!code) {
      this.logger.error('❌ Missing code in callback');
      this.redirectToApp(res, mobileRedirectUri, this.buildErrorQuery(LoginCallbackError.MissingParameters));
      return;
    }

    await this.authenticate(code, state, mobileRedirectUri, res);
  }

  private async authenticate(code: string, state: string, mobileRedirectUri: string, res: Response): Promise<void> {
    try {
      const { jwt, userId } = await this.authService.exchangeCodeForTokens(code, state);

      this.logger.log(`✅ Authentication successful for user: ${userId}`);
      res.redirect(`${mobileRedirectUri}#token=${encodeURIComponent(jwt)}`);
    } catch (exception: unknown) {
      this.logAuthenticationFailure(exception);
      this.redirectToApp(res, mobileRedirectUri, this.describeAuthenticationFailure(exception));
    }
  }

  private redirectToApp(res: Response, mobileRedirectUri: string, query: string): void {
    res.redirect(`${mobileRedirectUri}?${query}`);
  }

  private buildTeslaErrorQuery(error: string, errorDescription: string): string {
    const params = new URLSearchParams({ error });

    if (errorDescription) {
      params.set('error_description', errorDescription);
    }

    return params.toString();
  }

  private describeAuthenticationFailure(exception: unknown): string {
    if (exception instanceof UserNotApprovedException) {
      return this.buildErrorQuery(LoginCallbackError.UserNotApproved);
    }

    if (exception instanceof MissingPermissionsException) {
      return new URLSearchParams({
        error: LoginCallbackError.MissingPermissions,
        missing: exception.missingScopes.join(','),
      }).toString();
    }

    return this.buildErrorQuery(LoginCallbackError.AuthenticationFailed);
  }

  private logAuthenticationFailure(exception: unknown): void {
    if (exception instanceof UserNotApprovedException) {
      this.logger.log(`User added to waitlist: ${exception.email}`);
      return;
    }

    if (!(exception instanceof MissingPermissionsException)) {
      this.logger.error('❌ Error processing callback:', exception instanceof Error ? exception.message : 'Unknown error');
    }
  }

  private buildErrorQuery(error: LoginCallbackError): string {
    return new URLSearchParams({ error }).toString();
  }

  private getWebappUrl(): string {
    return process.env.WEBAPP_URL || 'http://localhost:4200';
  }
}
