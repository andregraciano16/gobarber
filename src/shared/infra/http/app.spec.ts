import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { mkdirSync, rmSync, writeFileSync } from 'fs';
import { request as httpRequest, Server } from 'http';
import { AddressInfo, createServer } from 'net';
import path from 'path';

// Sem TEST_REDIS_URL, a API fica sem Redis (porta fechada); com ela, os mesmos testes rodam contra um real.
const redisUrl = process.env.TEST_REDIS_URL;
const env = process.env;

const web = 'https://web.example.com';
const extra = 'https://admin.example.com';
const avatar = `spec-${randomUUID()}.png`;

let createApp: typeof import('./app').default;
let uploadFolder: string;
let closeRedisClients: () => void;

const servers: Server[] = [];
let log: jest.SpyInstance;
let errorLog: jest.SpyInstance;

async function closedPort(): Promise<number> {
    const server = createServer();
    await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
    const { port } = server.address() as AddressInfo;
    await new Promise(resolve => { server.close(resolve); });
    return port;
}

// Cada pedido do teste vem de um IP próprio: com Redis real, a contagem sobrevive entre execuções.
const randomIp = () => `2001:db8:${randomUUID().slice(0, 4)}:${randomUUID().slice(0, 4)}::1`;

async function start(variables: NodeJS.ProcessEnv = {}) {
    Object.assign(process.env, { NODE_ENV: 'production', APP_WEB_URL: `${web}/`, CORS_ORIGINS: extra, ...variables });
    const server = createApp().listen(0, '127.0.0.1');
    servers.push(server);
    await new Promise(resolve => { server.once('listening', resolve); });
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const ip = randomIp();

    return (route: string, options: RequestInit = {}) =>
        fetch(`${url}${route}`, { ...options, headers: { 'X-Forwarded-For': ip, ...options.headers } });
}

type Send = Awaited<ReturnType<typeof start>>;

const exhaust = async (send: Send, route = '/unknown') => {
    for (let sent = 0; sent < 600; sent += 50) {
        const responses = await Promise.all(Array.from({ length: 50 }, () => send(route)));
        expect(responses.filter(response => response.status === 429)).toHaveLength(0);
        await Promise.all(responses.map(response => response.arrayBuffer()));
    }
};

const logged = () => log.mock.calls.map(([line]) => String(line)).filter(line => line.startsWith('request '));
const settle = () => new Promise(resolve => setTimeout(resolve, 50));

const expectSecurityHeaders = (response: Response) => {
    expect(Object.fromEntries(response.headers)).toMatchObject({
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
        'referrer-policy': 'no-referrer',
        'strict-transport-security': 'max-age=15552000',
        'x-request-id': expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(response.headers.has('x-powered-by')).toBe(false);
    expect(response.headers.has('cross-origin-resource-policy')).toBe(false);
};

describe(`app ${redisUrl ? 'with' : 'without'} Redis`, () => {
    beforeAll(async () => {
        const redis = redisUrl ? new URL(redisUrl) : undefined;
        process.env = {
            ...env,
            APP_SECRET: 'test-secret',
            DB_USER: 'user',
            DB_PASS: 'pass',
            DB_NAME: 'name',
            REDIS_HOST: redis?.hostname ?? '127.0.0.1',
            REDIS_PORT: redis?.port || String(await closedPort()),
            REDIS_USER: '',
            REDIS_PASS: '',
            REDIS_TLS: 'false',
            TRUST_PROXY_HOPS: '1',
            RATE_LIMIT_ENABLED: '',
        };
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        // Depois das variáveis: os módulos de config as leem ao carregar.
        createApp = (await import('./app')).default;
        uploadFolder = (await import('@config/upload')).default.uploadFolder;
        closeRedisClients = (await import('../redis')).closeRedisClients;
        mkdirSync(uploadFolder, { recursive: true });
        writeFileSync(path.join(uploadFolder, avatar), 'image');
    });

    beforeEach(() => {
        log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    afterAll(async () => {
        rmSync(path.join(uploadFolder, avatar), { force: true });
        await Promise.all(servers.map(server => {
            server.closeAllConnections();
            return new Promise(resolve => { server.close(resolve); });
        }));
        // Sem Redis, um timer interno do ioredis ainda segura o Jest por 2 s.
        closeRedisClients();
        process.env = env;
    });

    it('should answer the health check without database, cache nor log, until the server closes', async () => {
        const send = await start();
        const response = await send('/health');

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ status: 'ok' });
        expect(response.headers.get('cache-control')).toBe('no-store');
        expectSecurityHeaders(response);
        await settle();
        expect(logged()).toEqual([]);

        const server = servers[servers.length - 1];
        server.closeAllConnections();
        server.close();
        await expect(send('/health')).rejects.toThrow();
    });

    it('should send the security headers on 200, 400, 401, 404, 429 and 500', async () => {
        const send = await start();
        const json = { method: 'POST', headers: { 'Content-Type': 'application/json' } };
        const { container } = await import('tsyringe');
        container.registerInstance('UserRepository', {
            findById: async () => { throw new Error('database down'); },
        });
        const { createSessionToken } = await import('@modules/users/utils/sessionToken');
        const token = createSessionToken(randomUUID(), 'hash');
        const responses = [
            await send('/health'),
            await send('/sessions', { ...json, body: '{' }),
            await send('/profile'),
            await send('/nothing'),
            await send('/files/nothing.png'),
            await send('/profile', { headers: { Authorization: `Bearer ${token}` } }),
        ];

        expect(responses.map(response => response.status)).toEqual([200, 400, 401, 404, 404, 500]);
        responses.forEach(expectSecurityHeaders);

        // O 500 tem o mesmo id no cabeçalho, no erro e na linha do pedido.
        const id = responses[5].headers.get('x-request-id');
        expect(errorLog).toHaveBeenCalledWith(`id=${id}`, expect.stringContaining('database down'));
        await settle();
        expect(logged()).toContainEqual(expect.stringContaining(`id=${id} method=GET route=/profile status=500`));

        const limited = await start();
        await exhaust(limited);
        const response = await limited('/profile', { headers: { Origin: web } });
        expect(response.status).toBe(429);
        expectSecurityHeaders(response);
        expect(response.headers.get('access-control-allow-origin')).toBe(web);
    }, 30000);

    it('should refuse the 601st request of the minute, keeping health, files, preflight and other counts', async () => {
        const send = await start();
        const { container } = await import('tsyringe');
        await import('@shared/container');
        const limiter = container.resolve<import('@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider').default>('AttemptLimiterProvider');
        const login = { rule: 'loginByEmail' as const, key: randomUUID() };
        for (let index = 0; index < 49; index += 1) {
            await limiter.hit(login);
        }

        for (let index = 0; index < 3; index += 1) {
            expect((await send('/health')).status).toBe(200);
            expect((await send(`/files/${avatar}`)).status).toBe(200);
            expect((await send('/unknown', { method: 'OPTIONS', headers: { Origin: web } })).status).toBe(204);
        }
        await exhaust(send);

        for (let index = 0; index < 3; index += 1) {
            const response = await send('/unknown');
            const retryAfter = Number(response.headers.get('retry-after'));
            expect(response.status).toBe(429);
            expect(retryAfter).toBeGreaterThan(0);
            expect(retryAfter).toBeLessThanOrEqual(60);
            expect(await response.json()).toEqual({ status: 'error', message: 'Too many attempts', retryAfter });
        }
        expect((await send('/health')).status).toBe(200);
        expect((await send(`/files/${avatar}`)).status).toBe(200);

        // A contagem de login continua onde estava: falta uma.
        await limiter.hit(login);
        await expect(limiter.hit(login)).rejects.toMatchObject({ statusCode: 429 });
    }, 30000);

    it('should count IPv6 addresses of the same /64 together', async () => {
        const send = await start();
        const from = (ip: string) => send('/unknown', { headers: { 'X-Forwarded-For': ip } });
        const block = randomIp().replace('::1', '');
        for (let sent = 0; sent < 600; sent += 50) {
            await Promise.all(Array.from({ length: 50 }, (_, index) => from(`${block}::${sent + index + 1}`)));
        }

        expect((await from(`${block}::ffff`)).status).toBe(429);
        expect((await from(randomIp())).status).toBe(404);
    }, 30000);

    it('should not limit locally, nor when turned off', async () => {
        for (const variables of [{ NODE_ENV: 'development' }, { RATE_LIMIT_ENABLED: 'false' }]) {
            const send = await start({ RATE_LIMIT_ENABLED: '', ...variables });
            await exhaust(send);
            expect((await send('/unknown')).status).toBe(404);
        }
        process.env.RATE_LIMIT_ENABLED = '';
    }, 30000);

    it('should open CORS only to the web and the extra origins in production', async () => {
        const send = await start();

        for (const origin of [web, extra]) {
            const response = await send('/health', { headers: { Origin: origin } });
            expect(response.headers.get('access-control-allow-origin')).toBe(origin);
            expect(response.headers.get('access-control-expose-headers')).toBe('Retry-After');
            expect(response.headers.get('vary')).toContain('Origin');
        }
        for (const origin of ['https://evil.example.com', 'http://web.example.com', `${web}.evil.com`, 'null']) {
            for (const method of ['GET', 'OPTIONS']) {
                const response = await send('/health', { method, headers: { Origin: origin } });
                expect(response.status).toBe(method === 'GET' ? 200 : 204);
                expect(response.headers.has('access-control-allow-origin')).toBe(false);
                expect(response.headers.get('vary')).toContain('Origin');
            }
        }
        const withoutOrigin = await send('/health');
        expect(withoutOrigin.status).toBe(200);
        expect(withoutOrigin.headers.has('access-control-allow-origin')).toBe(false);

        const preflight = await send('/profile', {
            method: 'OPTIONS',
            headers: {
                Origin: web,
                'Access-Control-Request-Method': 'PUT',
                'Access-Control-Request-Headers': 'authorization,content-type',
            },
        });
        expect(preflight.status).toBe(204);
        expect(Object.fromEntries(preflight.headers)).toMatchObject({
            'access-control-allow-origin': web,
            'access-control-allow-methods': 'GET,HEAD,PUT,PATCH,POST,DELETE',
            'access-control-allow-headers': 'authorization,content-type',
            'access-control-max-age': '600',
        });
    });

    it('should keep CORS open and send no HSTS nor access log outside production', async () => {
        const send = await start({ NODE_ENV: 'development' });
        const response = await send('/unknown', { headers: { Origin: 'https://any.example.com' } });

        expect(response.headers.get('access-control-allow-origin')).toBe('*');
        expect(response.headers.has('strict-transport-security')).toBe(false);
        expect(response.headers.has('x-request-id')).toBe(true);
        await settle();
        expect(logged()).toEqual([]);
    });

    it('should serve the photos with the headers and without blocking other sites', async () => {
        const send = await start();
        const response = await send(`/files/${avatar}`, { headers: { Origin: web } });

        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toBe('image/png');
        expectSecurityHeaders(response);
    });

    it('should log one line per request, with the route template and nothing sent by the client', async () => {
        const send = await start();
        const id = randomUUID();
        const secret = 'secret-token';
        const options = { headers: { 'User-Agent': secret, 'X-Request-Id': secret, Authorization: secret } };
        const routes = [
            ['PATCH', `/appointments/${id}/cancel?token=${secret}`, '/appointments/:id/cancel', 401],
            ['GET', '/Appointments/', '/appointments', 401],
            ['GET', `/appointments/me?x=${secret}`, '/appointments/me', 401],
            ['DELETE', '/closed-days/2026-12-29', '/closed-days/:day', 401],
            ['GET', `/appointments/${secret}`, 'desconhecida', 401],
            ['GET', `/${secret}`, 'desconhecida', 404],
        ] as const;

        for (const [method, url, route, status] of routes) {
            log.mockClear();
            const response = await send(url, { method, ...options });
            await settle();

            expect(response.headers.get('x-request-id')).not.toBe(secret);
            expect(logged()).toEqual([expect.stringMatching(new RegExp(
                `^request id=${response.headers.get('x-request-id')} method=${method} route=${route} status=${status} duration=\\d+ms$`,
            ))]);
        }

        log.mockClear();
        await send(`/files/${avatar}`);
        await send('/files/nothing.png');
        await send('/FILES/nothing.png');
        await send('/health');
        await send('/profile', { method: 'OPTIONS', headers: { Origin: web, 'Access-Control-Request-Method': 'PUT' } });
        await settle();
        expect(logged()).toEqual([]);
    });

    it('should log a request abandoned by the client', async () => {
        await start();
        const { port } = servers[servers.length - 1].address() as AddressInfo;
        const client = httpRequest({
            port,
            host: '127.0.0.1',
            method: 'POST',
            path: '/sessions',
            headers: { 'Content-Type': 'application/json', 'Content-Length': '100' },
        });
        client.on('error', () => undefined);
        client.write('{');
        await new Promise(resolve => setTimeout(resolve, 300));
        client.destroy();
        await new Promise(resolve => setTimeout(resolve, 300));

        expect(logged()).toEqual([expect.stringMatching(/method=POST route=\/sessions status=abandonado duration=\d+ms$/)]);
    });
});
