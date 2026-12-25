import findEnvironmentErrors, { findEnvironmentWarnings } from './environment';

const development = { APP_SECRET: 'secret', DB_USER: 'user', DB_PASS: 'pass', DB_NAME: 'name' };

const production = {
    ...development,
    NODE_ENV: 'production',
    APP_SECRET: '0123456789'.repeat(4),
    APP_WEB_URL: 'https://web.example.com',
    APP_API_URL: 'https://api.example.com',
    MAIL_DRIVER: 'smtp',
    SMTP_HOST: 'smtp.example.com',
    SMTP_USER: 'user',
    SMTP_PASS: 'pass',
    MAIL_FROM_EMAIL: 'no-reply@example.com',
    DB_HOST: 'db.example.com',
    DB_PORT: '5432',
    REDIS_HOST: 'redis.example.com',
    REDIS_PORT: '6379',
    TRUST_PROXY_HOPS: '0',
};

// Uma senha colada na variável errada.
const leaked = 'S3cr3t-pass';

describe('findEnvironmentErrors', () => {
    it('should accept the minimum of each environment', () => {
        expect(findEnvironmentErrors(development)).toEqual([]);
        expect(findEnvironmentErrors(production)).toEqual([]);
    });

    it('should keep accepting in development what only production refuses', () => {
        expect(findEnvironmentErrors({
            ...development,
            APP_WEB_URL: 'http://web.example.com',
            APP_API_URL: 'anything',
            MAIL_DRIVER: 'ethereal',
            DB_PORT: ' 5432',
            REDIS_PORT: '',
            TRUST_PROXY_HOPS: '',
            PORT: '',
            HOST: '',
        })).toEqual([]);
        const localWeb = 'http://user:pass@localhost:3000/?x#y';
        expect(findEnvironmentErrors({ ...production, NODE_ENV: 'development', APP_WEB_URL: localWeb })).toEqual([]);
    });

    it.each([undefined, '', 'development', 'test'])('should accept NODE_ENV=%p', value => {
        expect(findEnvironmentErrors({ ...development, NODE_ENV: value })).toEqual([]);
    });

    it.each(Object.keys(development))('should always require %s', name => {
        expect(findEnvironmentErrors({ ...development, [name]: '' }))
            .toEqual([`Missing required environment variables: ${name}`]);
    });

    it.each(Object.keys(production).filter(name => !['NODE_ENV', 'MAIL_DRIVER'].includes(name)))(
        'should require %s in production',
        name => {
            for (const value of [undefined, '', '  ']) {
                const errors = findEnvironmentErrors({ ...production, [name]: value });
                expect(errors[0]).toMatch(new RegExp(`^Missing required .*: ${name}$`));
            }
        },
    );

    it.each([
        ['APP_SECRET', '0123456789'.repeat(4).slice(9)],
        ['APP_SECRET', `${'0123456789'.repeat(4).slice(9)}  `],
        ['APP_SECRET', '012345678'.repeat(10)],
        ['APP_WEB_URL', 'http://web.example.com'],
        ['APP_API_URL', 'http://api.example.com'],
        ['APP_API_URL', 'api.example.com'],
        ['APP_API_URL', 'https://user:pass@api.example.com'],
        ['APP_API_URL', 'https://api.example.com?x=1'],
        ['APP_WEB_URL', 'https://user@web.example.com'],
        ['APP_WEB_URL', 'https://web.example.com/#'],
        ['MAIL_DRIVER', 'ethereal'],
        ['MAIL_DRIVER', ''],
        ['SMTP_PORT', '0'],
        ['DB_PORT', 'abc'],
        ['REDIS_PORT', '65536'],
        ['TRUST_PROXY_HOPS', '-1'],
        ['TRUST_PROXY_HOPS', 'true'],
    ])('should refuse %s=%p in production', (name, value) => {
        expect(findEnvironmentErrors({ ...production, [name]: value })).toEqual([expect.stringContaining(name)]);
    });

    it.each(['http://localhost:3333', 'http://127.0.0.1:3333', 'http://192.168.0.5'])(
        'should accept %s in production, for a local host',
        url => {
            expect(findEnvironmentErrors({ ...production, APP_WEB_URL: url, APP_API_URL: url })).toEqual([]);
        },
    );

    it.each([
        ['PORT', '0'],
        ['PORT', '65536'],
        ['PORT', '3333.5'],
        ['PORT', 'abc'],
        ['DB_SSL', 'yes'],
        ['DB_SSL', 'TRUE'],
        ['REDIS_TLS', '1'],
        ['TRUST_PROXY_HOPS', 'true'],
        ['TRUST_PROXY_HOPS', '6'],
        ['NODE_ENV', 'Production'],
        ['NODE_ENV', 'prod'],
        ['NODE_ENV', 'production '],
        ['HOST', 'localhost'],
        ['HOST', '127.0.0.1:3333'],
        ['APP_TIMEZONE', '-03:00'],
        ['MAIL_DRIVER', 'ses'],
        ['RATE_LIMIT_ENABLED', 'yes'],
        ['CORS_ORIGINS', '*'],
    ])('should always refuse %s=%p', (name, value) => {
        expect(findEnvironmentErrors({ ...development, [name]: value })).toEqual([expect.stringContaining(name)]);
    });

    it('should report every problem at once, without any value', () => {
        const names = [
            'PORT', 'APP_SECRET', 'APP_WEB_URL', 'APP_API_URL', 'APP_TIMEZONE', 'MAIL_DRIVER', 'SMTP_HOST', 'SMTP_PORT',
            'MAIL_FROM_EMAIL', 'DB_PORT', 'DB_SSL', 'REDIS_PORT', 'REDIS_TLS', 'TRUST_PROXY_HOPS',
            'RATE_LIMIT_ENABLED', 'CORS_ORIGINS', 'HOST',
        ];
        const env = Object.fromEntries(names.map(name => [name, `${leaked}@`]));
        const report = findEnvironmentErrors({ ...env, NODE_ENV: 'production' }).join('\n');

        for (const name of [...names, 'DB_HOST', 'DB_USER', 'DB_PASS', 'DB_NAME', 'REDIS_HOST', 'SMTP_USER', 'SMTP_PASS']) {
            expect(report).toContain(name);
        }
        expect(report).not.toContain(leaked);
    });
});

describe('findEnvironmentWarnings', () => {
    const secure = { ...production, DB_SSL: 'true', REDIS_TLS: 'true' };

    it('should warn once outside production', () => {
        for (const value of [undefined, '', 'development', 'test']) {
            expect(findEnvironmentWarnings({ ...development, NODE_ENV: value }))
                .toEqual([expect.stringContaining('do not expose this API to the internet')]);
        }
    });

    it('should warn in production about each protection turned off, without any value', () => {
        expect(findEnvironmentWarnings(secure)).toEqual([]);

        const warnings = findEnvironmentWarnings({
            ...secure,
            DB_SSL: '',
            REDIS_TLS: 'false',
            RATE_LIMIT_ENABLED: 'false',
            APP_WEB_URL: 'http://192.168.0.5',
        });
        expect(warnings).toEqual(['DB_SSL', 'REDIS_TLS', 'RATE_LIMIT_ENABLED', 'APP_WEB_URL'].map(name => expect.stringContaining(name)));
        expect(warnings.join()).not.toMatch(/example\.com|192\.168/);
    });

    it.each([
        ['127.0.0.1', 0], ['10.0.0.5', 0], ['::1', 0], ['localhost', 0], ['postgres', 0], ['db.railway.internal', 0],
        ['203.0.113.5', 1], ['2001:db8::1', 1], ['db.example.com', 1], ['internal.example.com', 1],
    ])('should tell whether the connection to %s leaves the private network', (host, count) => {
        expect(findEnvironmentWarnings({ ...secure, DB_SSL: 'false', DB_HOST: host })).toHaveLength(count);
    });
});
