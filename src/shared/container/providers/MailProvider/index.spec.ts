import 'reflect-metadata';

describe('MailProvider', () => {
    const env = process.env;

    beforeEach(() => {
        jest.resetModules();
        process.env = { ...env };
        for (const name of ['MAIL_DRIVER', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM_NAME']) {
            delete process.env[name];
        }
    });

    afterEach(() => {
        process.env = env;
    });

    async function resolveTwice(): Promise<object[]> {
        const { container } = await import('tsyringe');
        await import('.');
        container.registerInstance('MailTemplateProvider', {});
        return [container.resolve<object>('MailProvider'), container.resolve<object>('MailProvider')];
    }

    it('should use ethereal by default', async () => {
        const [provider, again] = await resolveTwice();

        expect(provider.constructor.name).toBe('EtherealMailProvider');
        expect(again).toBe(provider);
    });

    it('should use a single smtp provider when MAIL_DRIVER is smtp', async () => {
        Object.assign(process.env, {
            MAIL_DRIVER: 'smtp',
            SMTP_HOST: 'smtp.example.com',
            SMTP_USER: 'user',
            SMTP_PASS: 'pass',
            MAIL_FROM_EMAIL: 'no-reply@example.com',
            APP_WEB_URL: 'https://web.example.com',
        });
        const [provider, again] = await resolveTwice();

        expect(provider.constructor.name).toBe('SmtpMailProvider');
        expect(again).toBe(provider);
    });

    it('should not load with an incomplete smtp configuration', async () => {
        process.env.MAIL_DRIVER = 'smtp';

        await expect(import('.')).rejects.toThrow('SMTP_HOST');
    });
});
