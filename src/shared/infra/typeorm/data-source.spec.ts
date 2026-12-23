// Os valores vêm do teste, e não do .env da máquina.
jest.mock('dotenv/config', () => ({}));

describe('data-source', () => {
    const env = process.env;

    beforeEach(() => {
        jest.resetModules();
        process.env = { ...env, DB_USER: 'user', DB_PASS: 'pass', DB_NAME: 'name' };
        delete process.env.PGOPTIONS;
    });

    afterEach(() => {
        process.env = env;
    });

    const connectionOptions = async () => (await import('./data-source')).default.options;

    it('should open every connection in the business time zone', async () => {
        expect(await connectionOptions()).toMatchObject({
            extra: { options: '-c timezone=America/Sao_Paulo' },
        });
    });

    it('should keep the PGOPTIONS of the environment, with the business time zone prevailing', async () => {
        process.env.PGOPTIONS = '-c statement_timeout=5000 -c timezone=UTC';

        expect(await connectionOptions()).toMatchObject({
            extra: { options: '-c statement_timeout=5000 -c timezone=UTC -c timezone=America/Sao_Paulo' },
        });
    });

    it('should load whatever the e-mail configuration is', async () => {
        Object.assign(process.env, { MAIL_DRIVER: 'invalid', SMTP_PORT: 'invalid' });

        await expect(connectionOptions()).resolves.toMatchObject({ type: 'postgres' });
    });
});
