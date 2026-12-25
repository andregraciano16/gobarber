import 'reflect-metadata';
import 'express-async-errors';
import { AddressInfo } from 'net';
import { Server } from 'http';
import express from 'express';
import { errors } from 'celebrate';
import { container } from 'tsyringe';

import FakeAppointmentsRepository from '@modules/appointments/repositories/fakes/FakeAppointmentsRepository';
import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import FakeUserRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import FakeUserTokenRepository from '@modules/users/repositories/fakes/FakeUserTokenRepository';
import FakeHashProvider from '@modules/users/providers/HashProvider/fakes/FakeHashProvider';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeMailProvider from '@shared/container/providers/MailProvider/fakes/FakeMailProvider';
import FakeStorageProvider from '@shared/container/providers/StorageProvider/fakes/FakeSotrageProvider';
import errorHandler from '../middlewares/errorHandler';
import routes from '.';

const HOUR = 60 * 60 * 1000;
const user = { name: 'A', email: 'a@example.com', password: '123456' };

describe('account deletion routes', () => {
    let server: Server;
    let users: FakeUserRepository;
    let appointments: FakeAppointmentsRepository;
    let id: string;
    let token: string;

    const send = async (method: string, path: string, body?: object) => {
        const { port } = server.address() as AddressInfo;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
            method,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, Connection: 'close' },
            body: body && JSON.stringify(body),
        });
        const text = await response.text();
        return { status: response.status, body: text && JSON.parse(text) };
    };
    const remove = (password: unknown = user.password) => send('POST', '/profile/deletion', { password });

    beforeAll(done => {
        const app = express();
        app.use(express.json());
        app.use(routes);
        app.use(errors());
        app.use(errorHandler);
        server = app.listen(0, '127.0.0.1', done);
    });

    beforeEach(async () => {
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        users = new FakeUserRepository();
        appointments = new FakeAppointmentsRepository(users);
        container.registerInstance('UserRepository', users);
        container.registerInstance('AppointmentsRepository', appointments);
        container.registerInstance('UserTokenRepository', new FakeUserTokenRepository(users));
        container.registerInstance('NotificationRepository', new FakeNotificationRepository(users));
        container.registerInstance('HashProvider', new FakeHashProvider());
        container.registerInstance('MailProvider', new FakeMailProvider());
        container.registerInstance('StorageProvider', new FakeStorageProvider());
        container.registerInstance('CacheProvider', new FakeCacheProvider());
        container.registerInstance('AttemptLimiterProvider', new FakeAttemptLimiterProvider());
        ({ id } = (await send('POST', '/users', user)).body);
        ({ token } = (await send('POST', '/sessions', { email: user.email, password: user.password })).body);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    afterAll(done => {
        container.reset();
        server.close(done);
    });

    it('GET /profile/deletion should count the next active appointments', async () => {
        const provider = await users.create({ name: 'B', email: 'b@example.com', password: 'hash' });
        await users.promoteToProvider(provider.id);
        await appointments.create({ userId: id, providerId: provider.id, date: new Date(Date.now() + HOUR) });

        expect(await send('GET', '/profile/deletion')).toEqual({ status: 200, body: { as_client: 1, as_provider: 0 } });
    });

    it('POST /profile/deletion should answer 204 without body and end the session, the login and the link', async () => {
        expect(await remove()).toEqual({ status: 204, body: '' });

        const invalid = { status: 401, body: { message: 'Invalid JWT token' } };
        expect(await remove()).toMatchObject(invalid);
        expect(await send('GET', '/profile')).toMatchObject(invalid);
        expect(await send('POST', '/sessions', { email: user.email, password: user.password })).toMatchObject({ status: 401 });
        expect(await send('POST', '/password/forgot', { email: user.email })).toMatchObject({ status: 204 });
        const again = await send('POST', '/users', user);
        expect(again).toMatchObject({ status: 200, body: { is_provider: false } });
        expect(again.body.id).not.toBe(id);
    });

    it('POST /profile/deletion should refuse a wrong password and block with Retry-After like the profile', async () => {
        for (let attempt = 0; attempt < 5; attempt += 1) {
            expect(await remove('wrong')).toMatchObject({ status: 400, body: { message: 'Old password does not match' } });
        }
        expect(await remove()).toMatchObject({ status: 429, body: { message: 'Too many attempts', retryAfter: 900 } });
        // A contagem é a mesma da senha atual no perfil.
        expect(
            await send('PUT', '/profile', { name: 'A', email: 'other@example.com', oldPassword: user.password }),
        ).toMatchObject({ status: 429 });
        expect(await users.findById(id)).toMatchObject({ name: 'A' });
    });

    it.each<[string, object | undefined]>([
        ['no body', undefined],
        ['no password', {}],
        ['an empty password', { password: '' }],
        ['a password that is not a text', { password: 123456 }],
        ['another field', { password: user.password, id: 'x' }],
    ])('POST /profile/deletion should answer 400 with %s', async (_, body) => {
        expect(await send('POST', '/profile/deletion', body)).toMatchObject({
            status: 400,
            body: { message: 'Validation failed' },
        });
        expect(await users.findById(id)).toBeDefined();
    });

    it('should not show when an account was deleted', async () => {
        for (const path of ['/profile', '/providers']) {
            expect(JSON.stringify((await send('GET', path)).body)).not.toMatch(/deleted/i);
        }
    });
});
