import { Test, TestingModule } from '@nestjs/testing';
import { mock, MockProxy } from 'jest-mock-extended';
import { Response } from 'express';
import { CallbackController } from './callback.controller';
import { AuthService } from './auth.service';
import { OAuthProviderRequirements, oauthProviderRequirementsSymbol } from './interfaces/oauth-provider.requirements';
import { MissingPermissionsException } from '../../common/exceptions/missing-permissions.exception';
import { UserNotApprovedException } from '../../common/exceptions/user-not-approved.exception';

describe('The CallbackController class', () => {
  const fakeMobileRedirectUri = 'sentryguard://callback';
  const fakeMobileState = 'mobile-state';
  const fakeWebappUrl = 'https://sentryguard.test';
  const originalWebappUrl = process.env.WEBAPP_URL;
  let controller: CallbackController;
  let mockAuthService: MockProxy<AuthService>;
  let mockOAuthProvider: MockProxy<OAuthProviderRequirements>;
  let mockResponse: MockProxy<Response>;

  beforeEach(async () => {
    process.env.WEBAPP_URL = fakeWebappUrl;
    mockAuthService = mock<AuthService>();
    mockOAuthProvider = mock<OAuthProviderRequirements>();
    mockOAuthProvider.findMobileRedirectUri.calledWith(fakeMobileState).mockReturnValue(fakeMobileRedirectUri);
    mockResponse = mock<Response>();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [CallbackController],
      providers: [
        { provide: AuthService, useValue: mockAuthService },
        { provide: oauthProviderRequirementsSymbol, useValue: mockOAuthProvider },
      ],
    }).compile();

    controller = module.get<CallbackController>(CallbackController);
  });

  afterEach(() => {
    process.env.WEBAPP_URL = originalWebappUrl;
  });

  describe('The handleTeslaCallback() method', () => {
    describe('When the login did not start in the mobile app', () => {
      beforeEach(async () => {
        await controller.handleTeslaCallback('test-code', 'web-state', 'en-US', '', '', '', mockResponse);
      });

      it('should send the browser to the app download page', () => {
        expect(mockResponse.redirect).toHaveBeenCalledWith(`${fakeWebappUrl}/download`);
      });

      it('should not exchange the code for a session', () => {
        expect(mockAuthService.exchangeCodeForTokens).not.toHaveBeenCalled();
      });
    });

    describe('When the code and the mobile state are valid', () => {
      const fakeJwt = 'test-jwt-token';

      beforeEach(async () => {
        mockAuthService.exchangeCodeForTokens.mockResolvedValue({ userId: 'test-user-id', jwt: fakeJwt });

        await controller.handleTeslaCallback('test-code', fakeMobileState, 'en-US', '', '', '', mockResponse);
      });

      it('should exchange the code with the state', () => {
        expect(mockAuthService.exchangeCodeForTokens).toHaveBeenCalledWith('test-code', fakeMobileState);
      });

      it('should redirect to the mobile app with the JWT in the hash', () => {
        expect(mockResponse.redirect).toHaveBeenCalledWith(`${fakeMobileRedirectUri}#token=${encodeURIComponent(fakeJwt)}`);
      });

      it('should not set any cookie', () => {
        expect(mockResponse.cookie).not.toHaveBeenCalled();
      });
    });

    describe('When Tesla returns an error param', () => {
      describe('When the error has a description', () => {
        beforeEach(async () => {
          await controller.handleTeslaCallback(
            '',
            fakeMobileState,
            'fr-FR',
            '',
            'login_cancelled',
            'User cancelled login',
            mockResponse
          );
        });

        it('should redirect to the mobile app with the error and its description', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(
            `${fakeMobileRedirectUri}?error=login_cancelled&error_description=User+cancelled+login`
          );
        });

        it('should not exchange the code for a session', () => {
          expect(mockAuthService.exchangeCodeForTokens).not.toHaveBeenCalled();
        });
      });

      describe('When the error params try to smuggle a token into the deep link', () => {
        beforeEach(async () => {
          await controller.handleTeslaCallback(
            '',
            fakeMobileState,
            'en-US',
            '',
            'x#token=attacker&token=attacker',
            '&token=attacker',
            mockResponse
          );
        });

        it('should encode them so the deep link carries no token', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(
            `${fakeMobileRedirectUri}?error=x%23token%3Dattacker%26token%3Dattacker&error_description=%26token%3Dattacker`
          );
        });
      });
    });

    describe('When the code is missing', () => {
      beforeEach(async () => {
        await controller.handleTeslaCallback('', fakeMobileState, 'en-US', '', '', '', mockResponse);
      });

      it('should redirect to the mobile app with the missing_parameters error', () => {
        expect(mockResponse.redirect).toHaveBeenCalledWith(`${fakeMobileRedirectUri}?error=missing_parameters`);
      });

      it('should not exchange the code for a session', () => {
        expect(mockAuthService.exchangeCodeForTokens).not.toHaveBeenCalled();
      });
    });

    describe('When the user is not approved yet', () => {
      beforeEach(async () => {
        mockAuthService.exchangeCodeForTokens.mockRejectedValue(new UserNotApprovedException('pending@tesla.com'));

        await controller.handleTeslaCallback('test-code', fakeMobileState, 'en-US', '', '', '', mockResponse);
      });

      it('should redirect to the mobile app with the user_not_approved error and without the email', () => {
        expect(mockResponse.redirect).toHaveBeenCalledWith(`${fakeMobileRedirectUri}?error=user_not_approved`);
      });
    });

    describe('When Tesla permissions are missing', () => {
      beforeEach(async () => {
        mockAuthService.exchangeCodeForTokens.mockRejectedValue(
          new MissingPermissionsException(['vehicle_device_data', 'offline_access'])
        );

        await controller.handleTeslaCallback('test-code', fakeMobileState, 'en-US', '', '', '', mockResponse);
      });

      it('should redirect to the mobile app with the missing scopes', () => {
        expect(mockResponse.redirect).toHaveBeenCalledWith(
          `${fakeMobileRedirectUri}?error=missing_permissions&missing=vehicle_device_data%2Coffline_access`
        );
      });
    });

    describe('When the authentication fails unexpectedly', () => {
      beforeEach(async () => {
        mockAuthService.exchangeCodeForTokens.mockRejectedValue(new Error('Tesla authentication failed'));

        await controller.handleTeslaCallback('test-code', fakeMobileState, 'en-US', '', '', '', mockResponse);
      });

      it('should redirect to the mobile app with a generic error instead of the internal message', () => {
        expect(mockResponse.redirect).toHaveBeenCalledWith(`${fakeMobileRedirectUri}?error=authentication_failed`);
      });
    });
  });
});
