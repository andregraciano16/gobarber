import fs from 'fs';
import os from 'os';
import path from 'path';
import { importClassesFromDirectories } from 'typeorm/util/DirectoryExportedClassesLoader';

// Os valores vêm do teste, e não do .env da máquina.
jest.mock('dotenv/config', () => ({}));

describe('data-source', () => {
    const env = process.env;

    beforeEach(() => {
        jest.resetModules();
        process.env = { ...env, DB_USER: 'user', DB_PASS: 'pass', DB_NAME: 'name' };
        delete process.env.PGOPTIONS;
        delete process.env.DB_SSL;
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

    it('should limit the time to connect and use TLS only with DB_SSL=true, validating the certificate', async () => {
        expect(await connectionOptions()).toMatchObject({ connectTimeoutMS: 10000, ssl: undefined });

        jest.resetModules();
        process.env.DB_SSL = 'false';
        expect(await connectionOptions()).toMatchObject({ ssl: undefined });

        jest.resetModules();
        process.env.DB_SSL = 'true';
        expect(await connectionOptions()).toMatchObject({ ssl: { rejectUnauthorized: true } });

        jest.resetModules();
        process.env.DB_SSL = 'S3cr3t-pass';
        await expect(connectionOptions()).rejects.toThrow('DB_SSL must be "true" or "false"');
    });

    it.each(['entities', 'migrations'] as const)('should not load test files among the %s', async option => {
        const [pattern] = (await connectionOptions())[option] as string[];
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'data-source-'));

        try {
            for (const extension of ['ts', 'js']) {
                fs.writeFileSync(path.join(folder, `${extension}File.${extension}`), `exports.${extension}File = class ${extension}File {};`);
                fs.writeFileSync(path.join(folder, `File.spec.${extension}`), 'throw new Error("test file loaded");');
            }
            const logger = { log: jest.fn() } as unknown as Parameters<typeof importClassesFromDirectories>[0];
            const classes = await importClassesFromDirectories(logger, [path.join(folder, path.basename(pattern))]);

            expect(classes.map(({ name }) => name).sort()).toEqual(['jsFile', 'tsFile']);
        } finally {
            fs.rmSync(folder, { recursive: true });
        }
    }, 30000);

    it('should load whatever the e-mail configuration is', async () => {
        Object.assign(process.env, { MAIL_DRIVER: 'invalid', SMTP_PORT: 'invalid' });

        await expect(connectionOptions()).resolves.toMatchObject({ type: 'postgres' });
    });
});
