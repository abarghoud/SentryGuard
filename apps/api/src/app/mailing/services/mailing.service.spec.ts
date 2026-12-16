import { mock, MockProxy } from 'jest-mock-extended';
import { MailingService } from './mailing.service';
import type { EmailServiceRequirements } from '../interfaces/email-service.requirements';

describe('The MailingService class', () => {
  const fakeEmail = 'owner@tesla.com';
  const originalEnv = { ...process.env };
  let mockEmailService: MockProxy<EmailServiceRequirements>;
  let service: MailingService;

  beforeEach(() => {
    process.env.ZEPTOMAIL_TEMPLATE_TOKEN_REVOKED_EN = 'token-revoked-en-template';
    process.env.DISCORD_INVITE_URL = 'https://discord.test/invite';
    mockEmailService = mock<EmailServiceRequirements>();
    service = new MailingService(mockEmailService);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe('The sendTeslaDisconnectedEmail() method', () => {
    describe('When WEBAPP_URL is configured with a trailing slash', () => {
      beforeEach(async () => {
        process.env.WEBAPP_URL = 'https://sentryguard.test/';

        await service.sendTeslaDisconnectedEmail(fakeEmail, 'en', { name: 'Owner' });
      });

      it('should point the reconnect link to the app download page', () => {
        expect(mockEmailService.sendTemplateEmail).toHaveBeenCalledWith(fakeEmail, 'token-revoked-en-template', {
          name: 'Owner',
          reconnectUrl: 'https://sentryguard.test/download',
          discordUrl: 'https://discord.test/invite',
        });
      });
    });

    describe('When WEBAPP_URL is not configured', () => {
      beforeEach(async () => {
        delete process.env.WEBAPP_URL;

        await service.sendTeslaDisconnectedEmail(fakeEmail, 'en', { name: 'Owner' });
      });

      it('should point the reconnect link to the public download page', () => {
        expect(mockEmailService.sendTemplateEmail).toHaveBeenCalledWith(
          fakeEmail,
          'token-revoked-en-template',
          expect.objectContaining({ reconnectUrl: 'https://sentryguard.org/download' })
        );
      });
    });

    describe('When no template is configured for the language', () => {
      beforeEach(async () => {
        delete process.env.ZEPTOMAIL_TEMPLATE_TOKEN_REVOKED_FR;

        await service.sendTeslaDisconnectedEmail(fakeEmail, 'fr', { name: 'Owner' });
      });

      it('should not send any email', () => {
        expect(mockEmailService.sendTemplateEmail).not.toHaveBeenCalled();
      });
    });
  });
});
