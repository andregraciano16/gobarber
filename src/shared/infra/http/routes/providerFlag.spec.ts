import 'reflect-metadata';
import 'express-async-errors';
import { AddressInfo } from 'net';
import { Server } from 'http';
import express from 'express';
import { errors } from 'celebrate';
import { container } from 'tsyringe';

import FakeUserRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import FakeUserTokenRepository from '@modules/users/repositories/fakes/FakeUserTokenRepository';
import FakeHashProvider from '@modules/users/providers/HashProvider/fakes/FakeHashProvider';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import errorHandler from '../middlewares/errorHandler';
import routes from '.';

const user = { name: 'A', email: 'a@example.com', password: '123456' };

describe('is_provider', () => {
    let server: Server;
    let users: FakeUserRepository;

    const send = async (method: string, path: string, body?: object, token?: string) => {
        const { port } = server.address() as AddressInfo;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
            method,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, Connection: 'close' },
            body: body && JSON.stringify(body),
        });
        return { status: response.status, body: await response.json() };
    };

    beforeAll(done => {
        const app = express();
        app.use(express.json());
        app.use(routes);
        app.use(errors());
        app.use(errorHandler);
        server = app.listen(0, '127.0.0.1', done);
    });

    beforeEach(() => {
        users = new FakeUserRepository();
        container.registerInstance('UserRepository', users);
        container.registerInstance('UserTokenRepository', new FakeUserTokenRepository());
        container.registerInstance('HashProvider', new FakeHashProvider());
        container.registerInstance('CacheProvider', new FakeCacheProvider());
        container.registerInstance('AttemptLimiterProvider', new FakeAttemptLimiterProvider());
    });

    afterAll(done => {
        container.reset();
        server.close(done);
    });

    it('should come in the signup, the login and the profile, without the password', async () => {
        const profile = { name: user.name, email: user.email };
        const created = await send('POST', '/users', user);
        expect(created).toMatchObject({ status: 200, body: { is_provider: false } });

        for (const is_provider of [false, true]) {
            users.setProvider(created.body.id, is_provider);
            const session = await send('POST', '/sessions', { email: user.email, password: user.password });
            const { token } = session.body;
            const bodies = [
                session.body.user,
                (await send('GET', '/profile', undefined, token)).body,
                (await send('PUT', '/profile', profile, token)).body,
            ];
            for (const body of bodies) {
                expect(body).toMatchObject({ id: created.body.id, is_provider, avatar_url: null });
                expect(body).not.toHaveProperty('isProvider');
                expect(body).not.toHaveProperty('password');
            }
        }
    });

    it.each(['is_provider', 'isProvider'])('should not be accepted as %s in the signup nor in the profile', async field => {
        const refused = { status: 400, body: { message: 'Validation failed', validation: { body: { keys: [field] } } } };

        expect(await send('POST', '/users', { ...user, [field]: true })).toMatchObject(refused);
        expect(await users.findByEmail(user.email)).toBeUndefined();

        await send('POST', '/users', user);
        const { token } = (await send('POST', '/sessions', { email: user.email, password: user.password })).body;
        const profile = { name: user.name, email: user.email, [field]: true };
        expect(await send('PUT', '/profile', profile, token)).toMatchObject(refused);
        expect(await users.findAllProviders()).toEqual([]);
    });
});
