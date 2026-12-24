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
    let users: FakeUserRepository;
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
        users = new FakeUserRepository();
        const createUser = async (email: string) => {
            const user = await users.create({ name: email, email, password: 'hash' });
            return { id: user.id, token: createSessionToken(user.id, user.password) };
        };
        client = await createUser('client@example.com');
        provider = await createUser('provider@example.com');
        other = await createUser('other@example.com');
        // Só o cliente não é barbeiro.
        await users.promoteToProvider(provider.id);
        await users.promoteToProvider(other.id);
        container.registerInstance('UserRepository', users);
        container.registerInstance('NotificationRepository', new FakeNotificationRepository());
    });

    beforeEach(() => {
        appointments = new FakeAppointmentsRepository(users);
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
        // Liberar o horário não muda nada para o cliente.
        const before = await send('GET', '/appointments?include_canceled=true');
        await appointments.release(id, provider.id);
        expect(await send('GET', '/appointments?include_canceled=true')).toEqual(before);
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

    it.each(['abc', '[9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d]'])('PATCH /appointments/%s/release should answer 400', async id => {
        expect(await send('PATCH', `/appointments/${id}/release`)).toMatchObject(invalid('params', 'id'));
    });

    it('PATCH /appointments/:id/release should answer 204 without body to the provider and 404 to the others', async () => {
        const { id } = await book(new Date(Date.now() + HOUR));
        const release = (token: string) => send('PATCH', `/appointments/${id.toUpperCase()}/release`, { token });
        const notFound = { status: 404, body: { status: 'error', message: 'Appointment not found' } };

        expect(await release(provider.token)).toEqual({
            status: 400,
            body: { status: 'error', message: 'Only canceled appointments can be released' },
        });
        await appointments.cancelByProvider(id, provider.id, new Date());

        for (const { token } of [client, other]) {
            expect(await release(token)).toEqual(notFound);
        }
        expect(await release(provider.token)).toEqual({ status: 204, body: '' });
        expect(await release(provider.token)).toEqual({ status: 204, body: '' });
    });

    describe('/closed-days', () => {
        const date = new Date();
        date.setDate(date.getDate() + 1);
        date.setHours(12, 0, 0, 0);
        const [year, month, dayOfMonth] = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
        const day = [year, month, dayOfMonth].map(part => String(part).padStart(2, '0')).join('-');
        const closedDays = (query: string, token = provider.token) => send('GET', `/closed-days?${query}`, { token });

        it('should close, refuse the booking, list, reopen and accept it again, only for who is logged in', async () => {
            const bookDay = () => send('POST', '/appointments', { body: { providerId: provider.id, date } });
            const unavailable = async () => {
                const path = `/providers/${provider.id}`;
                const hours = await send('GET', `${path}/day-availability?year=${year}&month=${month}&day=${dayOfMonth}`);
                const days = await send('GET', `${path}/month-availability?year=${year}&month=${month}`);
                return [
                    hours.body.filter(({ available }: { available: boolean }) => !available).length,
                    !days.body[dayOfMonth - 1].available,
                ];
            };
            const { id } = await book(date);
            const query = `year=${year}&month=${month}`;

            for (let attempt = 0; attempt < 2; attempt += 1) {
                expect(await send('PUT', `/closed-days/${day}`, { token: provider.token })).toEqual({ status: 204, body: '' });
            }

            expect(await closedDays(query)).toEqual({ status: 200, body: [day] });
            expect(await closedDays(query, other.token)).toEqual({ status: 200, body: [] });
            expect(await unavailable()).toEqual([10, true]);
            expect(await bookDay()).toEqual({
                status: 400,
                body: { status: 'error', message: 'This appointment is already booked' },
            });
            const agenda = await send('GET', `/appointments/me?${query}&day=${dayOfMonth}`, { token: provider.token });
            expect(agenda.body).toMatchObject([{ id, canceled_by_provider: true, slot_released: true }]);

            for (let attempt = 0; attempt < 2; attempt += 1) {
                expect(await send('DELETE', `/closed-days/${day}`, { token: provider.token })).toEqual({ status: 204, body: '' });
            }

            expect(await closedDays(query)).toEqual({ status: 200, body: [] });
            expect(await unavailable()).toEqual([0, false]);
            expect(await bookDay()).toMatchObject({ status: 200 });
        });

        it('should refuse to close a past day', async () => {
            expect(await send('PUT', '/closed-days/2020-05-10', { token: provider.token })).toEqual({
                status: 400,
                body: { status: 'error', message: 'Past days cannot be closed' },
            });
        });

        it.each([
            '2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '2026-12-00', '10000-01-01', '+010000-01-01', '1969-12-31',
            '0000-01-01', '2026-1-1', '20261229', '29-12-2026', '2026-12-29T12:00:00Z', 'amanhã',
        ])('should refuse the day %s', async text => {
            for (const method of ['PUT', 'DELETE']) {
                expect(await send(method, `/closed-days/${encodeURIComponent(text)}`, { token: provider.token })).toMatchObject(invalid('params', 'day'));
            }
        });

        it('should refuse to close a day too far, but still reopen it', async () => {
            for (const text of ['9999-12-31', '2096-02-29']) {
                expect(await send('PUT', `/closed-days/${text}`, { token: provider.token })).toEqual({
                    status: 400,
                    body: { status: 'error', message: 'Days can only be closed up to 1 year ahead' },
                });
                expect(await send('DELETE', `/closed-days/${text}`, { token: provider.token })).toEqual({ status: 204, body: '' });
            }
        });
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
        for (const [method, path] of [
            ['PATCH', '/appointments/abc/cancel'],
            ['PATCH', '/appointments/abc/release'],
            ['GET', '/appointments/me'],
            ['GET', '/closed-days'],
            ['PUT', '/closed-days/abc'],
        ]) {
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

    describe('only providers', () => {
        const query = 'year=2028&month=2&day=1';
        const forbidden = { status: 403, body: { status: 'error', message: 'Only providers can access this resource' } };
        const notFound = (status: number) => ({ status, body: { status: 'error', message: 'Provider not found' } });
        const date = new Date();
        date.setDate(date.getDate() + 1);
        date.setHours(12, 0, 0, 0);

        it.each([
            ['GET', `/appointments/me?${query}`, 200],
            ['GET', `/closed-days?${query}`, 200],
            ['PUT', '/closed-days/2028-02-01', 400],
            ['DELETE', '/closed-days/2028-02-01', 204],
            ['PUT', '/closed-days/abc', 400],
        ])('%s %s should answer 403 to a client and follow the promotion with the same token', async (method, path, status) => {
            expect(await send(method, path)).toEqual(forbidden);

            users.setProvider(client.id, true);
            expect(await send(method, path)).toMatchObject({ status });

            users.setProvider(client.id, false);
            expect(await send(method, path)).toEqual(forbidden);
            // A sessão continua valendo.
            expect(await send('GET', '/appointments')).toMatchObject({ status: 200 });
        });

        it('should list only the providers, except the own', async () => {
            const list = async (token: string) =>
                (await send('GET', '/providers', { token })).body.map(({ id }: { id: string }) => id);

            expect(await list(client.token)).toEqual([provider.id, other.id]);
            expect(await list(provider.token)).toEqual([other.id]);
        });

        it('should not find who is not a provider in the availability nor to book', async () => {
            for (const id of [client.id, randomUUID()]) {
                for (const list of ['day-availability', 'month-availability']) {
                    expect(await send('GET', `/providers/${id}/${list}?${query}`)).toEqual(notFound(404));
                }
                expect(
                    await send('POST', '/appointments', { token: provider.token, body: { providerId: id, date } }),
                ).toEqual(notFound(400));
            }
        });

        it('should keep canceling and releasing by who owns the appointment', async () => {
            const { id } = await appointments.create({ providerId: other.id, userId: client.id, date });
            users.setProvider(other.id, false);

            expect(await send('PATCH', `/appointments/${id}/cancel`, { token: other.token })).toMatchObject({ status: 204 });
            expect(await send('PATCH', `/appointments/${id}/release`, { token: other.token })).toMatchObject({ status: 204 });
            users.setProvider(other.id, true);
        });
    });

    // ":provider" vira o id do prestador, que ainda não existe aqui.
    const dayPaths = ['/appointments/me', '/providers/:provider/day-availability'];
    const paths = [...dayPaths, '/providers/:provider/month-availability', '/closed-days'];
    const list = (path: string, query: string) =>
        send('GET', `${path.replace(':provider', other.id)}?${query}`, { token: provider.token });

    describe.each(paths)('GET %s', path => {
        it.each([
            ['year=2028&month=2&day=29', 'year 2028 with a leap day'],
            ['year=1970&month=1&day=1', 'the first year'],
            ['year=9999&month=12&day=31', 'the last year'],
            ['year=2028&month=2&day=1&other=1&other=2', 'extra parameters'],
        ])('should accept %s (%s)', async query => {
            expect(await list(path, query)).toMatchObject({ status: 200 });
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
            expect(await list(path, query)).toMatchObject(invalid('query', field));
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
            expect(await list(path, query)).toMatchObject(invalid('query', 'day'));
        });
    });
});
