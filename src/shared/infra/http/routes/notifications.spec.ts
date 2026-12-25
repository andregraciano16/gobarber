import 'reflect-metadata';
import 'express-async-errors';
import { randomUUID } from 'crypto';
import { AddressInfo } from 'net';
import { Server } from 'http';
import express from 'express';
import { errors } from 'celebrate';
import { container } from 'tsyringe';

import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import FakeUserRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import { createSessionToken } from '@modules/users/utils/sessionToken';
import errorHandler from '../middlewares/errorHandler';
import routes from '.';

describe('notifications routes', () => {
    let server: Server;
    let notifications: FakeNotificationRepository;
    let user: { id: string; token: string };
    let other: { id: string; token: string };

    const send = async (method: string, path: string, { token, body }: { token?: string; body?: unknown } = {}) => {
        const { port } = server.address() as AddressInfo;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
            method,
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token ?? user.token}`,
                Connection: 'close',
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const text = await response.text();
        return { status: response.status, headers: response.headers, body: text && JSON.parse(text) };
    };

    const notify = async (content: string, minute = 0, recipient_id = user.id) => {
        const notification = (await notifications.create({ recipient_id, author_id: null, content }))!;
        notification.created_at = new Date(Date.UTC(2020, 4, 10, 13, minute));
        return notification;
    };

    const list = async (token?: string) => (await send('GET', '/notifications', { token })).body;
    const read = (ids: unknown, token?: string) => send('PATCH', '/notifications/read', { token, body: { ids } });

    beforeAll(done => {
        const app = express();
        app.use(express.json());
        app.use(routes);
        app.use(errors());
        app.use(errorHandler);
        server = app.listen(0, '127.0.0.1', done);
    });

    beforeAll(async () => {
        const users = new FakeUserRepository();
        const createUser = async (email: string) => {
            const created = await users.create({ name: email, email, password: 'hash' });
            return { id: created.id, token: createSessionToken(created.id, created.password) };
        };
        user = await createUser('user@example.com');
        other = await createUser('other@example.com');
        container.registerInstance('UserRepository', users);
    });

    beforeEach(() => {
        notifications = new FakeNotificationRepository();
        container.registerInstance('NotificationRepository', notifications);
    });

    afterAll(done => {
        container.reset();
        server.close(done);
    });

    it('GET /notifications should list the own unread ones, newest first, without caching', async () => {
        const first = await notify('first', 1);
        const second = await notify('second', 2);
        await notify('of the other', 3, other.id);

        const response = await send('GET', '/notifications');

        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(response.body).toStrictEqual([
            { id: second.id, content: 'second', created_at: '2020-05-10T13:02:00.000Z' },
            { id: first.id, content: 'first', created_at: '2020-05-10T13:01:00.000Z' },
        ]);
    });

    it('GET /notifications should answer at most 50', async () => {
        for (let minute = 0; minute < 51; minute += 1) {
            await notify(String(minute), minute);
        }

        const body = await list();

        expect(body).toHaveLength(50);
        expect(body[0].content).toBe('50');
    });

    it('PATCH /notifications/read should answer 204 and repeat without error', async () => {
        const { id } = await notify('a');
        await notify('b');

        expect(await read([id.toUpperCase()])).toMatchObject({ status: 204, body: '' });
        expect(await read([id, id])).toMatchObject({ status: 204, body: '' });
        expect((await list()).map(({ content }: { content: string }) => content)).toEqual(['b']);
    });

    it('PATCH /notifications/read should ignore ids of others and missing ones', async () => {
        const { id } = await notify('of the other', 0, other.id);

        expect(await read([id, randomUUID()])).toMatchObject({ status: 204 });
        expect(await list(other.token)).toMatchObject([{ id }]);
    });

    it('PATCH /notifications/read should accept 50 ids', async () => {
        expect(await read(Array.from({ length: 50 }, () => randomUUID()))).toMatchObject({ status: 204 });
    });

    it.each<[string, unknown]>([
        ['no body', undefined],
        ['no ids', {}],
        ['ids not being a list', { ids: randomUUID() }],
        ['an empty list', { ids: [] }],
        ['51 ids', { ids: Array.from({ length: 51 }, () => randomUUID()) }],
        ['an invalid id', { ids: [randomUUID(), 'abc'] }],
        ['an id without hyphens', { ids: [randomUUID().replace(/-/g, '')] }],
        ['a null id', { ids: [null] }],
        ['another field', { ids: [randomUUID()], recipient_id: randomUUID() }],
    ])('PATCH /notifications/read should answer 400 with %s', async (_, body) => {
        const markAsRead = jest.spyOn(notifications, 'markAsRead');

        expect(await send('PATCH', '/notifications/read', { body })).toMatchObject({
            status: 400,
            body: { message: 'Validation failed' },
        });
        expect(markAsRead).not.toHaveBeenCalled();
    });

    it('should check the session before the body', async () => {
        expect(await send('GET', '/notifications', { token: 'invalid' })).toMatchObject({ status: 401 });
        expect(await read('abc', 'invalid')).toMatchObject({ status: 401 });
    });
});
