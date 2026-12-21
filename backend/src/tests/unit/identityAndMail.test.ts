describe('identityProviders', () => {
  beforeEach(() => jest.resetModules());

  it('refuses Google and Apple sign-in when no client ids are configured', async () => {
    process.env.GOOGLE_CLIENT_IDS = '';
    process.env.APPLE_CLIENT_IDS = '';
    const providers = await import('../../services/identityProviders');
    await expect(providers.verifyGoogleIdToken('x')).rejects.toThrow(/isn’t available right now/);
    await expect(providers.verifyAppleIdentityToken('x')).rejects.toThrow(/isn’t available right now/);
  });

  it('rejects tokens that are not valid JWTs', async () => {
    process.env.GOOGLE_CLIENT_IDS = 'app.apps.googleusercontent.com';
    process.env.APPLE_CLIENT_IDS = 'org.zeroplastic.app';
    const providers = await import('../../services/identityProviders');
    const { UnauthorizedError: FreshError } = await import('../../utils/errors');
    await expect(providers.verifyGoogleIdToken('not-a-jwt')).rejects.toBeInstanceOf(FreshError);
    await expect(providers.verifyAppleIdentityToken('not-a-jwt')).rejects.toBeInstanceOf(FreshError);
  });
});

describe('mailer', () => {
  beforeEach(() => jest.resetModules());

  it('logs instead of sending when SMTP is not configured in development', async () => {
    process.env.SMTP_HOST = '';
    process.env.NODE_ENV = 'development';
    const { sendEmail } = await import('../../config/mailer');
    await expect(sendEmail('a@example.org', 'Hi', 'Body')).resolves.toBeUndefined();
  });

  it('fails loudly in production without SMTP', async () => {
    process.env.SMTP_HOST = '';
    process.env.NODE_ENV = 'production';
    const { sendEmail } = await import('../../config/mailer');
    await expect(sendEmail('a@example.org', 'Hi', 'Body')).rejects.toThrow(/SMTP_HOST/);
    process.env.NODE_ENV = 'test';
  });

  it('sends through SMTP when configured', async () => {
    process.env.SMTP_HOST = 'smtp.example.org';
    process.env.SMTP_PORT = '465';
    process.env.SMTP_USER = 'user';
    const sendMail = jest.fn().mockResolvedValue({});
    jest.doMock('nodemailer', () => ({ __esModule: true, default: { createTransport: jest.fn(() => ({ sendMail })) } }));
    const { sendEmail } = await import('../../config/mailer');
    await sendEmail('a@example.org', 'Hi', 'Body');
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'a@example.org', subject: 'Hi', text: 'Body' }));
    process.env.SMTP_HOST = '';
  });
});
