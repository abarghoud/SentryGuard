import { Test, TestingModule } from '@nestjs/testing';
import { mock, MockProxy } from 'jest-mock-extended';
import { Response } from 'express';
import { CallbackController } from './callback.controller';
import { AuthService } from './auth.service';
import { MissingPermissionsException } from '../../common/exceptions/missing-permissions.exception';
import { UserNotApprovedException } from '../../common/exceptions/user-not-approved.exception';

describe('The CallbackController class', () => {
  const fakeMobileRedirectUri = 'sentryguard://callback';
  let controller: CallbackController;
  let mockAuthService: MockProxy<AuthService>;
  let mockResponse: MockProxy<Response>;

  beforeEach(async () => {
    mockAuthService = mock<AuthService>();
    mockResponse = mock<Response>();
    mockResponse.redirect.mockReturnValue(undefined as any);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [CallbackController],
      providers: [{ provide: AuthService, useValue: mockAuthService }],
    }).compile();

    controller = module.get<CallbackController>(CallbackController);
  });

  describe('The handleTeslaCallback() method', () => {
    describe('When Tesla returns an error param', () => {
      describe('When error is login_cancelled', () => {
        beforeEach(async () => {
          await controller.handleTeslaCallback(
            '',
            '',
            'fr-FR',
            '',
            'login_cancelled',
            'User cancelled login',
            mockResponse
          );
        });

        it('should redirect to the webapp callback with the error and description', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(
            expect.stringContaining('error=login_cancelled')
          );
          expect(mockResponse.redirect).toHaveBeenCalledWith(
            expect.stringContaining('error_description=User+cancelled+login')
          );
        });

        it('should not call exchangeCodeForTokens', () => {
          expect(mockAuthService.exchangeCodeForTokens).not.toHaveBeenCalled();
        });
      });

      describe('When error has no description', () => {
        beforeEach(async () => {
          await controller.handleTeslaCallback(
            '',
            '',
            'en-US',
            '',
            'access_denied',
            '',
            mockResponse
          );
        });

        it('should redirect to the webapp callback with only the error', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(
            expect.stringContaining('error=access_denied')
          );
        });
      });
    });

    describe('When code and state are missing and no error param', () => {
      beforeEach(async () => {
        await controller.handleTeslaCallback(
          '',
          '',
          'en-US',
          '',
          '',
          '',
          mockResponse
        );
      });

      it('should redirect to the webapp callback with missing_parameters error', () => {
        expect(mockResponse.redirect).toHaveBeenCalledWith(
          expect.stringContaining('error=missing_parameters')
        );
      });

      it('should not call exchangeCodeForTokens', () => {
        expect(mockAuthService.exchangeCodeForTokens).not.toHaveBeenCalled();
      });
    });

    describe('When code and state are valid', () => {
      const mockJwt = 'test-jwt-token';

      describe('When it is a webapp redirection', () => {
        beforeEach(async () => {
          mockAuthService.exchangeCodeForTokens.mockResolvedValue({
            userId: 'test-user-id',
            jwt: mockJwt,
          });

          await controller.handleTeslaCallback(
            'test-code',
            'test-state',
            'en-US',
            'https://auth.tesla.com',
            '',
            '',
            mockResponse
          );
        });

        it('should call exchangeCodeForTokens with code and state', () => {
          expect(mockAuthService.exchangeCodeForTokens).toHaveBeenCalledWith(
            'test-code',
            'test-state'
          );
        });

        it('should set a temporary httpOnly cookie with the JWT token', () => {
          expect(mockResponse.cookie).toHaveBeenCalledWith(
            'sentryguard_temp_token',
            mockJwt,
            expect.objectContaining({
              httpOnly: true,
              secure: false,
              sameSite: 'strict',
              path: '/auth/session',
              maxAge: 60000,
            })
          );
        });

        it('should redirect to the webapp callback URL without hash', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(
            expect.stringMatching(/\/callback$/)
          );
        });
      });

      describe('When it is a mobile app redirection', () => {
        const mockMobileRedirectUri = 'sentryguard://callback';

        beforeEach(async () => {
          mockAuthService.exchangeCodeForTokens.mockResolvedValue({
            userId: 'test-user-id',
            jwt: mockJwt,
            mobileRedirectUri: mockMobileRedirectUri,
          });

          await controller.handleTeslaCallback(
            'test-code',
            'test-state',
            'en-US',
            'https://auth.tesla.com',
            '',
            '',
            mockResponse
          );
        });

        it('should redirect to the mobile redirect URI with the JWT in the hash', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(
            `${mockMobileRedirectUri}#token=${encodeURIComponent(mockJwt)}`
          );
        });
      });
    });

    describe('When exchangeCodeForTokens throws', () => {
      const expectedError = 'Authentication failed';

      beforeEach(async () => {
        mockAuthService.exchangeCodeForTokens.mockRejectedValue(
          new Error(expectedError)
        );

        await controller.handleTeslaCallback(
          'test-code',
          'test-state',
          'en-US',
          '',
          '',
          '',
          mockResponse
        );
      });

      it('should redirect to the webapp callback with the error message', () => {
        expect(mockResponse.redirect).toHaveBeenCalledWith(
          expect.stringContaining(`/callback?error=${encodeURIComponent(expectedError)}`)
        );
      });
    });

    describe('When the user is not approved yet', () => {
      const fakeEmail = 'pending@tesla.com';

      beforeEach(() => {
        mockAuthService.exchangeCodeForTokens.mockRejectedValue(new UserNotApprovedException(fakeEmail));
      });

      describe('When the login started on the webapp', () => {
        beforeEach(async () => {
          await controller.handleTeslaCallback('test-code', 'web-state', 'en-US', '', '', '', mockResponse);
        });

        it('should redirect to the webapp waitlist with the email', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(
            expect.stringMatching(new RegExp(`/waitlist\\?email=${encodeURIComponent(fakeEmail)}$`))
          );
        });
      });

      describe('When the login started on the mobile app', () => {
        beforeEach(async () => {
          mockAuthService.findMobileRedirectUri.calledWith('mobile-state').mockReturnValue(fakeMobileRedirectUri);

          await controller.handleTeslaCallback('test-code', 'mobile-state', 'en-US', '', '', '', mockResponse);
        });

        it('should redirect to the mobile app with the user_not_approved error and without the email', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(`${fakeMobileRedirectUri}?error=user_not_approved`);
        });
      });
    });

    describe('When Tesla permissions are missing', () => {
      beforeEach(() => {
        mockAuthService.exchangeCodeForTokens.mockRejectedValue(
          new MissingPermissionsException(['vehicle_device_data', 'offline_access'])
        );
      });

      describe('When the login started on the webapp', () => {
        beforeEach(async () => {
          await controller.handleTeslaCallback('test-code', 'web-state', 'en-US', '', '', '', mockResponse);
        });

        it('should redirect to the webapp callback with the missing permissions message', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(
            expect.stringContaining(
              `/callback?error=${encodeURIComponent('Missing required permissions: vehicle_device_data, offline_access')}`
            )
          );
        });
      });

      describe('When the login started on the mobile app', () => {
        beforeEach(async () => {
          mockAuthService.findMobileRedirectUri.calledWith('mobile-state').mockReturnValue(fakeMobileRedirectUri);

          await controller.handleTeslaCallback('test-code', 'mobile-state', 'en-US', '', '', '', mockResponse);
        });

        it('should redirect to the mobile app with the missing scopes', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(
            `${fakeMobileRedirectUri}?error=missing_permissions&missing=vehicle_device_data%2Coffline_access`
          );
        });
      });
    });

    describe('When the login started on the mobile app and fails', () => {
      describe('When Tesla returns an error param', () => {
        beforeEach(async () => {
          mockAuthService.findMobileRedirectUri.calledWith('mobile-state').mockReturnValue(fakeMobileRedirectUri);

          await controller.handleTeslaCallback('', 'mobile-state', 'fr-FR', '', 'login_cancelled', '', mockResponse);
        });

        it('should redirect to the mobile app with the Tesla error', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(`${fakeMobileRedirectUri}?error=login_cancelled`);
        });
      });

      describe('When the error params try to smuggle a token into the deep link', () => {
        beforeEach(async () => {
          mockAuthService.findMobileRedirectUri.calledWith('mobile-state').mockReturnValue(fakeMobileRedirectUri);

          await controller.handleTeslaCallback(
            '',
            'mobile-state',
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

      describe('When the code is missing', () => {
        beforeEach(async () => {
          mockAuthService.findMobileRedirectUri.calledWith('mobile-state').mockReturnValue(fakeMobileRedirectUri);

          await controller.handleTeslaCallback('', 'mobile-state', 'en-US', '', '', '', mockResponse);
        });

        it('should redirect to the mobile app with the missing_parameters error', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(`${fakeMobileRedirectUri}?error=missing_parameters`);
        });
      });

      describe('When the authentication fails unexpectedly', () => {
        beforeEach(async () => {
          mockAuthService.exchangeCodeForTokens.mockRejectedValue(new Error('Tesla authentication failed'));
          mockAuthService.findMobileRedirectUri.calledWith('mobile-state').mockReturnValue(fakeMobileRedirectUri);

          await controller.handleTeslaCallback('test-code', 'mobile-state', 'en-US', '', '', '', mockResponse);
        });

        it('should redirect to the mobile app with a generic error instead of the internal message', () => {
          expect(mockResponse.redirect).toHaveBeenCalledWith(`${fakeMobileRedirectUri}?error=authentication_failed`);
        });
      });
    });
  });
});