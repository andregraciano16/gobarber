import 'reflect-metadata';
import 'express-async-errors';
import { AddressInfo } from 'net';
import { Server } from 'http';
import express, { NextFunction, Request, Response } from 'express';
import { errors } from 'celebrate';
import { container } from 'tsyringe';

import FakeUserRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import FakeHashProvider from '@modules/users/providers/HashProvider/fakes/FakeHashProvider';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import routes from '.';

// Liga a rota ao limite: o IP usado na contagem é o da requisição.
describe('POST /users attempt limit', () => {
    let server: Server;
    let sequence = 0;

    const signup = async (ip: string, body?: object) => {
        const { port } = server.address() as AddressInfo;
        sequence += 1;
        const response = await fetch(`http://127.0.0.1:${port}/users`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, Connection: 'close' },
            body: JSON.stringify(body ?? { name: 'A', email: `user${sequence}@example.com`, password: '123456' }),
        });
        await response.text();
        return response.status;
    };

    beforeAll(done => {
        container.registerInstance('UserRepository', new FakeUserRepository());
        container.registerInstance('HashProvider', new FakeHashProvider());
        container.registerInstance('CacheProvider', new FakeCacheProvider());
        container.registerInstance('AttemptLimiterProvider', new FakeAttemptLimiterProvider());

        const app = express();
        app.set('trust proxy', 1);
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

    it('should count per request IP, ignoring invalid bodies', async () => {
        const ip = '203.0.113.1';

        for (let index = 0; index < 25; index += 1) {
            await expect(signup(ip, {})).resolves.toBe(400);
        }

        const statuses = await Promise.all(Array.from({ length: 25 }, () => signup(ip)));

        expect(statuses.filter(status => status === 200)).toHaveLength(20);
        expect(statuses.filter(status => status === 429)).toHaveLength(5);
        await expect(signup('203.0.113.2')).resolves.toBe(200);
    });
});
