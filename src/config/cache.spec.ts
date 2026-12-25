describe('cache', () => {
    const env = process.env;

    const redisOptions = async (variables: NodeJS.ProcessEnv) => {
        jest.resetModules();
        process.env = { ...variables };
        return (await import('./cache')).default.config.redis;
    };

    afterEach(() => {
        process.env = env;
    });

    it('should connect without TLS nor user by default', async () => {
        for (const value of [undefined, '', 'false']) {
            expect(await redisOptions({ REDIS_TLS: value, REDIS_USER: '' })).toMatchObject({
                port: 6379,
                username: undefined,
                password: undefined,
                tls: undefined,
            });
        }
    });

    it('should validate the certificate and send the host name with REDIS_TLS=true', async () => {
        const variables = { REDIS_TLS: 'true', REDIS_USER: 'user', REDIS_PASS: 'pass' };

        expect(await redisOptions({ ...variables, REDIS_HOST: 'redis.example.com' })).toMatchObject({
            username: 'user',
            password: 'pass',
            tls: { rejectUnauthorized: true, servername: 'redis.example.com' },
        });
        expect(await redisOptions({ ...variables, REDIS_HOST: '10.0.0.5' })).toMatchObject({
            tls: { rejectUnauthorized: true, servername: undefined },
        });
    });

    it('should refuse any other value of REDIS_TLS', async () => {
        await expect(redisOptions({ REDIS_TLS: 'S3cr3t-pass' })).rejects.toThrow('REDIS_TLS must be "true" or "false"');
    });
});
