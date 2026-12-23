import 'reflect-metadata';
import 'express-async-errors';
import { AddressInfo } from 'net';
import { Server } from 'http';
import express, { NextFunction, Request, Response } from 'express';
import { errors } from 'celebrate';
import { container } from 'tsyringe';

import FakeUserRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import FakeUserTokenRepository from '@modules/users/repositories/fakes/FakeUserTokenRepository';
import FakeHashProvider from '@modules/users/providers/HashProvider/fakes/FakeHashProvider';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import { createSessionToken } from '@modules/users/utils/sessionToken';
import routes from '.';

describe('name length', () => {
    let server: Server;
    let token: string;

    const statusOf = async (method: string, path: string, body: object) => {
        const { port } = server.address() as AddressInfo;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
            method,
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
                Connection: 'close',
            },
            body: JSON.stringify(body),
        });
        await response.text();
        return response.status;
    };

    beforeAll(done => {
        const app = express();
        app.use(express.json());
        app.use(routes);
        app.use(errors());
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        app.use((err: { statusCode?: number }, request: Request, response: Response, next: NextFunction) => {
            response.status(err.statusCode ?? 500).end();
        });
        server = app.listen(0, '127.0.0.1', done);
    });

    afterAll(done => {
        container.reset();
        server.close(done);
    });

    beforeAll(async () => {
        const users = new FakeUserRepository();
        container.registerInstance('UserRepository', users);
        container.registerInstance('UserTokenRepository', new FakeUserTokenRepository());
        container.registerInstance('HashProvider', new FakeHashProvider());
        container.registerInstance('CacheProvider', new FakeCacheProvider());
        container.registerInstance('AttemptLimiterProvider', new FakeAttemptLimiterProvider());

        const user = await users.create({ name: 'A', email: 'a@example.com', password: 'hash' });
        token = createSessionToken(user.id, user.password);
    });

    it.each([
        [100, 200],
        [101, 400],
    ])('POST /users with %i characters answers %i', async (length, status) => {
        const body = { name: 'a'.repeat(length), email: `user${length}@example.com`, password: '123456' };

        await expect(statusOf('POST', '/users', body)).resolves.toBe(status);
    });

    it.each([
        [100, 200],
        [101, 400],
    ])('PUT /profile with %i characters answers %i', async (length, status) => {
        const body = { name: 'a'.repeat(length), email: 'a@example.com' };

        await expect(statusOf('PUT', '/profile', body)).resolves.toBe(status);
    });
});
