import 'reflect-metadata';
import 'express-async-errors';
import { randomUUID } from 'crypto';
import { AddressInfo } from 'net';
import { Server } from 'http';
import express from 'express';
import { errors } from 'celebrate';
import { container } from 'tsyringe';

import FakeAppointmentsRepository from '@modules/appointments/repositories/fakes/FakeAppointmentsRepository';
import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import FakeUserRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import { createSessionToken } from '@modules/users/utils/sessionToken';
import { bookingByUser } from '@modules/appointments/utils/attempts';
import errorHandler from '../middlewares/errorHandler';
import routes from '.';

const HOUR = 60 * 60 * 1000;

describe('appointments routes', () => {
    let server: Server;
    let appointments: FakeAppointmentsRepository;
    let client: { id: string; token: string };
    let provider: { id: string; token: string };
    let other: { id: string; token: string };

    const send = async (method: string, path: string, { token, body }: { token?: string; body?: object } = {}) => {
        const { port } = server.address() as AddressInfo;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
            method,
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token ?? client.token}`,
                Connection: 'close',
            },
            body: body && JSON.stringify(body),
        });
        const text = await response.text();
        return { status: response.status, body: text && JSON.parse(text) };
    };

    const book = (date: Date) => appointments.create({ providerId: provider.id, userId: client.id, date });

    const invalid = (segment: string, field: string) => ({
        status: 400,
        body: { message: 'Validation failed', validation: { [segment]: { keys: [field] } } },
    });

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
            const user = await users.create({ name: email, email, password: 'hash' });
            return { id: user.id, token: createSessionToken(user.id, user.password) };
        };
        client = await createUser('client@example.com');
        provider = await createUser('provider@example.com');
        other = await createUser('other@example.com');
        container.registerInstance('UserRepository', users);
        container.registerInstance('NotificationRepository', new FakeNotificationRepository());
    });

    beforeEach(() => {
        appointments = new FakeAppointmentsRepository();
        container.registerInstance('AppointmentsRepository', appointments);
        container.registerInstance('CacheProvider', new FakeCacheProvider());
        container.registerInstance('AttemptLimiterProvider', new FakeAttemptLimiterProvider());
    });

    afterAll(done => {
        container.reset();
        server.close(done);
    });

    it('GET /appointments should list the next appointments of the user', async () => {
        const { id, date } = await book(new Date(Date.now() + HOUR));

        const response = await send('GET', '/appointments');

        expect(response.status).toBe(200);
        expect(response.body).toEqual([
            {
                id,
                date: date.toISOString(),
                local_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
                time: expect.stringMatching(/^\d{2}:\d{2}$/),
                cancelable: false,
                provider: null,
            },
        ]);
        expect(await send('GET', '/appointments', { token: provider.token })).toEqual({ status: 200, body: [] });
    });

    it('GET /appointments should include the ones canceled by the provider only when asked', async () => {
        const { id } = await book(new Date(Date.now() + HOUR));
        await appointments.cancelByProvider(id, provider.id, new Date());

        for (const query of ['', '?include_canceled=false', '?other=1&other=2']) {
            expect(await send('GET', `/appointments${query}`)).toEqual({ status: 200, body: [] });
        }
        expect(await send('GET', '/appointments?include_canceled=true')).toMatchObject({
            status: 200,
            body: [{ id, cancelable: false, canceled_by_provider: true }],
        });
    });

    it.each(['include_canceled=', 'include_canceled=1', 'include_canceled=true&include_canceled=true', 'include_canceled[]=true'])(
        'GET /appointments?%s should answer 400',
        async query => {
            expect(await send('GET', `/appointments?${query}`)).toMatchObject(invalid('query', 'include_canceled'));
        },
    );

    it('PATCH /appointments/:id/cancel should answer 204 without body, also when repeated', async () => {
        const { id } = await book(new Date(Date.now() + 3 * HOUR));

        expect(await send('PATCH', `/appointments/${id}/cancel`)).toEqual({ status: 204, body: '' });
        expect(await send('PATCH', `/appointments/${id}/cancel`)).toEqual({ status: 204, body: '' });
    });

    it('PATCH /appointments/:id/cancel should refuse someone else, a missing id and a late request', async () => {
        const { id } = await book(new Date(Date.now() + HOUR));
        const notFound = { status: 404, body: { status: 'error', message: 'Appointment not found' } };

        expect(await send('PATCH', `/appointments/${id}/cancel`, { token: other.token })).toEqual(notFound);
        expect(await send('PATCH', `/appointments/${randomUUID()}/cancel`)).toEqual(notFound);
        expect(await send('PATCH', `/appointments/${id}/cancel`)).toEqual({
            status: 400,
            body: {
                status: 'error',
                message: 'Appointments can only be canceled up to 2 hours before the scheduled time',
            },
        });
    });

    it('PATCH /appointments/:id/cancel by the provider should be accepted until the scheduled time', async () => {
        const cancel = (id: string) => send('PATCH', `/appointments/${id}/cancel`, { token: provider.token });
        const next = await book(new Date(Date.now() + HOUR));
        const past = await book(new Date(Date.now() - 1));

        expect(await cancel(next.id)).toEqual({ status: 204, body: '' });
        expect(await cancel(next.id)).toEqual({ status: 204, body: '' });
        expect(await cancel(past.id)).toEqual({
            status: 400,
            body: { status: 'error', message: 'Appointments can only be canceled before the scheduled time' },
        });
    });

    // As duas últimas o Joi aceitaria como UUID, mas o Postgres não.
    it.each([
        'abc',
        '1',
        '9b1deb4d3b7d4bad9bdd2b0d7b3dcb6d',
        '9b1deb4d:3b7d:4bad:9bdd:2b0d7b3dcb6d',
        '[9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d]',
    ])('PATCH /appointments/%s/cancel should answer 400', async id => {
        expect(await send('PATCH', `/appointments/${id}/cancel`)).toMatchObject(invalid('params', 'id'));
    });

    describe('spelling of the provider id', () => {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        tomorrow.setHours(12, 0, 0, 0);
        const query = `year=${tomorrow.getFullYear()}&month=${tomorrow.getMonth() + 1}&day=${tomorrow.getDate()}`;
        const bookWith = (providerId: string, token = client.token) =>
            send('POST', '/appointments', { token, body: { providerId, date: tomorrow } });

        it.each<[string, (id: string) => string]>([
            ['brackets', id => `[${id}]`],
            ['braces', id => `{${id}}`],
            ['colons', id => id.replace(/-/g, ':')],
            ['no hyphens', id => id.replace(/-/g, '')],
        ])('should answer 400 with %s', async (_, spell) => {
            const id = spell(provider.id);

            expect(await bookWith(id)).toMatchObject(invalid('body', 'providerId'));
            for (const list of ['month-availability', 'day-availability']) {
                expect(await send('GET', `/providers/${id}/${list}?${query}`)).toMatchObject(
                    invalid('params', 'providerId'),
                );
            }
        });

        it('should not book with yourself in upper case', async () => {
            expect(await bookWith(provider.id.toUpperCase(), provider.token)).toMatchObject({
                status: 400,
                body: { message: "You can't create appointment with yourself" },
            });
        });

        it('should book, update the cached agenda, find the hour and cancel in upper case', async () => {
            const agenda = async () => (await send('GET', `/appointments/me?${query}`, { token: provider.token })).body;
            expect(await agenda()).toEqual([]);

            const { status, body } = await bookWith(provider.id.toUpperCase());

            expect(status).toBe(200);
            expect(body.providerId).toBe(provider.id);
            expect(await agenda()).toMatchObject([{ id: body.id, canceled_at: null }]);
            const day = await send('GET', `/providers/${provider.id.toUpperCase()}/day-availability?${query}`);
            expect(day.body.find(({ hour }: { hour: number }) => hour === 12)).toMatchObject({ available: false });

            expect(await send('PATCH', `/appointments/${body.id.toUpperCase()}/cancel`)).toMatchObject({ status: 204 });
            expect(await agenda()).toMatchObject([
                { id: body.id, canceled_at: expect.any(String), canceled_by_provider: false },
            ]);
        });

        it('should keep the hour unavailable after the provider cancels', async () => {
            const { body } = await bookWith(provider.id);

            expect(await send('PATCH', `/appointments/${body.id}/cancel`, { token: provider.token })).toMatchObject({
                status: 204,
            });

            const day = await send('GET', `/providers/${provider.id}/day-availability?${query}`);
            expect(day.body.find(({ hour }: { hour: number }) => hour === 12)).toMatchObject({ available: false });
            for (const { token } of [client, other]) {
                expect(await bookWith(provider.id, token)).toMatchObject({
                    status: 400,
                    body: { message: 'This appointment is already booked' },
                });
            }
            expect(await bookWith(other.id)).toMatchObject({ status: 200 });
            const agenda = await send('GET', `/appointments/me?${query}`, { token: provider.token });
            expect(agenda.body).toMatchObject([{ id: body.id, canceled_by_provider: true }]);
        });
    });

    it('should answer 429 above the limit of appointments and still cancel', async () => {
        const limiter = new FakeAttemptLimiterProvider();
        container.registerInstance('AttemptLimiterProvider', limiter);
        await Promise.all(Array.from({ length: 20 }, () => limiter.hit(bookingByUser(client.id))));
        const { id } = await book(new Date(Date.now() + 3 * HOUR));
        const date = new Date();
        date.setDate(date.getDate() + 1);
        date.setHours(12, 0, 0, 0);

        expect(await send('POST', '/appointments', { body: { providerId: provider.id, date } })).toEqual({
            status: 429,
            body: { status: 'error', message: 'Too many attempts', retryAfter: 3600 },
        });
        expect(await send('PATCH', `/appointments/${id}/cancel`)).toMatchObject({ status: 204 });
    });

    it('should check the session before the parameters', async () => {
        for (const [method, path] of [['PATCH', '/appointments/abc/cancel'], ['GET', '/appointments/me']]) {
            expect(await send(method, path, { token: 'invalid' })).toMatchObject({ status: 401 });
        }
    });

    it.each([
        ['missing', undefined],
        ['null', null],
        ['invalid', 'amanhã'],
        ['too far', '+275760-09-13T00:00:00.000Z'],
        ['in the year 10000', '+010000-01-01T12:00:00.000Z'],
    ])('POST /appointments should answer 400 when the date is %s', async (_, date) => {
        expect(await send('POST', '/appointments', { body: { providerId: provider.id, date } })).toMatchObject(
            invalid('body', 'date'),
        );
    });

    it.each(['-271821-04-20T00:00:00.000Z', '-005000-01-01T12:00:00.000Z', '1900-01-01T12:00:00.000Z'])(
        'POST /appointments should answer that %s is past, without searching for it',
        async date => {
            const findByDate = jest.spyOn(appointments, 'findByDate');

            expect(await send('POST', '/appointments', { body: { providerId: provider.id, date } })).toEqual({
                status: 400,
                body: { status: 'error', message: "You cant't create an appointment on a past date. " },
            });
            expect(findByDate).not.toHaveBeenCalled();
        },
    );

    const dayPaths = ['/appointments/me', `/providers/${randomUUID()}/day-availability`];
    const paths = [...dayPaths, `/providers/${randomUUID()}/month-availability`];

    describe.each(paths)('GET %s', path => {
        it.each([
            ['year=2028&month=2&day=29', 'year 2028 with a leap day'],
            ['year=1970&month=1&day=1', 'the first year'],
            ['year=9999&month=12&day=31', 'the last year'],
            ['year=2028&month=2&day=1&other=1&other=2', 'extra parameters'],
        ])('should accept %s (%s)', async query => {
            expect(await send('GET', `${path}?${query}`)).toMatchObject({ status: 200 });
        });

        it.each([
            ['month=2&day=1', 'year'],
            ['year=2028&day=1', 'month'],
            ['year=1969&month=2&day=1', 'year'],
            ['year=10000&month=2&day=1', 'year'],
            ['year=abc&month=2&day=1', 'year'],
            ['year=&month=2&day=1', 'year'],
            ['year=2028&month=0&day=1', 'month'],
            ['year=2028&month=13&day=1', 'month'],
            ['year=2028&month=1.5&day=1', 'month'],
            ['year=2028&month=2&month=2&day=1', 'month'],
            ['year=2028&month[]=2&day=1', 'month'],
        ])('should refuse %s', async (query, field) => {
            expect(await send('GET', `${path}?${query}`)).toMatchObject(invalid('query', field));
        });
    });

    describe.each(dayPaths)('GET %s', path => {
        it.each([
            'year=2028&month=2',
            'year=2028&month=2&day=0',
            'year=2028&month=2&day=30',
            'year=2027&month=2&day=29',
            'year=2028&month=2&day=31',
            'year=2028&month=4&day=31',
            'year=2028&month=1&day=32',
            'day=31&month=2&year=2028',
            'year=2028&month=2&day=1&day=1',
        ])('should refuse %s', async query => {
            expect(await send('GET', `${path}?${query}`)).toMatchObject(invalid('query', 'day'));
        });
    });
});
