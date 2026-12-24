import { AddressInfo } from 'net';
import { Server } from 'http';
import express from 'express';
import { MulterError } from 'multer';
import { QueryFailedError } from 'typeorm';

import AppError from '@shared/error/AppError';
import TooManyAttemptsError from '@shared/error/TooManyAttemptsError';
import errorHandler from './errorHandler';

const secrets = ['john@example.com', '$2a$08$passwordhash', 'reset-token'];

const errors: Record<string, unknown> = {
    query: new QueryFailedError(
        `INSERT INTO "users" VALUES ('${secrets[0]}')`,
        secrets,
        // A segunda linha da mensagem imita uma linha da pilha.
        Object.assign(new Error(`invalid input: "${secrets[0]}\n    at ${secrets[2]}"`), {
            code: '23505',
            detail: `Key (email)=(${secrets[0]}) already exists.`,
            table: 'users',
            constraint: 'UniqueUserEmail',
            where: secrets[1],
        }),
    ),
    extra: Object.assign(new Error('command failed'), {
        code: 'ECONNRESET',
        body: { email: secrets[0], password: secrets[1] },
        command: { args: secrets },
    }),
    app: new AppError('Appointment not found', 404),
    attempts: new TooManyAttemptsError(30),
    large: new MulterError('LIMIT_FILE_SIZE'),
    upload: new MulterError('LIMIT_UNEXPECTED_FILE'),
    unknown: new Error('connection lost'),
};

describe('errorHandler', () => {
    let server: Server;
    let log: jest.SpyInstance;

    const send = async (path: string, options: RequestInit = {}) => {
        const { port } = server.address() as AddressInfo;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
            method: 'POST',
            ...options,
            headers: { 'Content-Type': 'application/json', Connection: 'close', ...options.headers },
        });
        return { status: response.status, body: await response.json(), headers: response.headers };
    };

    beforeAll(done => {
        const app = express();
        app.use(express.json());
        app.post('/errors/:name', (request, response, next) => next(errors[request.params.name]));
        app.use(errorHandler);
        server = app.listen(0, '127.0.0.1', done);
    });

    afterAll(done => {
        server.close(done);
    });

    beforeEach(() => {
        log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        log.mockRestore();
    });

    it.each(['{"password":"my-secret"', '{"password":my-secret}', '"my-secret"'])(
        'should answer 400 to the malformed JSON %s without logging nor returning it',
        async body => {
            const response = await send('/', { body });

            expect(response).toMatchObject({ status: 400, body: { status: 'error', message: 'Invalid JSON' } });
            expect(log).not.toHaveBeenCalled();
        },
    );

    it.each([
        ['a large body', 413, 'Payload Too Large', { body: JSON.stringify({ password: 'my-secret'.repeat(20_000) }) }],
        ['an unknown charset', 415, 'Unsupported Media Type', {
            body: '{"password":"my-secret"}',
            headers: { 'Content-Type': 'application/json; charset=my-secret' },
        }],
        ['an unknown encoding', 415, 'Unsupported Media Type', {
            body: '{"password":"my-secret"}',
            headers: { 'Content-Encoding': 'my-secret' },
        }],
        ['a corrupted compression', 400, 'Bad Request', {
            body: '{"password":"my-secret"}',
            headers: { 'Content-Encoding': 'gzip' },
        }],
    ])('should keep the status of %s', async (_, status, message, options) => {
        expect(await send('/', options)).toMatchObject({ status, body: { status: 'error', message } });
        expect(log).not.toHaveBeenCalled();
    });

    it('should answer 400 to a malformed path', async () => {
        expect(await send('/errors/%ZZ')).toMatchObject({ status: 400 });
    });

    it.each([
        ['app', 404, { status: 'error', message: 'Appointment not found' }],
        ['attempts', 429, { status: 'error', message: 'Too many attempts', retryAfter: 30 }],
        ['large', 413, { status: 'error', message: 'File too large (max 2MB)' }],
        ['upload', 400, { status: 'error', message: 'Invalid upload' }],
    ])('should keep the answer of the %s error', async (name, status, body) => {
        const response = await send(`/errors/${name}`);

        expect(response.status).toBe(status);
        expect(response.body).toEqual(body);
        expect(response.headers.get('Retry-After')).toBe(name === 'attempts' ? '30' : null);
        expect(log).not.toHaveBeenCalled();
    });

    it('should log an unknown error and answer 500 without its message', async () => {
        const response = await send('/errors/unknown');

        expect(response.status).toBe(500);
        expect(response.body).toEqual({ status: 'error', message: 'Internal server error' });
        expect(log.mock.calls).toEqual([[(errors.unknown as Error).stack]]);
    });

    const logged = () => log.mock.calls.flat().join('\n') as string;

    it('should log a query error without its message, detail, query and parameters', async () => {
        expect(await send('/errors/query')).toMatchObject({ status: 500, body: { message: 'Internal server error' } });

        expect(logged()).toMatch(
            /^QueryFailedError code=23505 table=users constraint=UniqueUserEmail\n {4}at .*errorHandler\.spec\.ts/,
        );
        secrets.forEach(secret => expect(logged()).not.toContain(secret));
    });

    it('should log the other errors with message, stack and code, without the extra properties', async () => {
        await send('/errors/extra');

        expect(logged()).toMatch(/^Error: command failed\n {4}at .*errorHandler\.spec\.ts[\s\S]*\ncode=ECONNRESET$/);
        secrets.forEach(secret => expect(logged()).not.toContain(secret));
    });
});
