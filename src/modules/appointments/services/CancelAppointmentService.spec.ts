import Appointment from '../infra/typeorm/entities/Appointment';
import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';
import CancelAppointmentService from './CancelAppointmentService';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';

let appointments: FakeAppointmentsRepository;
let notifications: FakeNotificationRepository;
let cache: FakeCacheProvider;
let users: FakeUsersRepository;
let cancelAppointment: CancelAppointmentService;
let notify: jest.SpyInstance;
let invalidate: jest.SpyInstance;

const HOUR = 60 * 60 * 1000;
const date = new Date(2020, 4, 10, 13);
const deadline = date.getTime() - 2 * HOUR;

const book = () => appointments.create({ providerId: 'provider', userId: 'client', date });
const cancel = (appointmentId: string, userId = 'client') => cancelAppointment.execute({ appointmentId, userId });

describe('CancelAppointment', () => {
    beforeEach(() => {
        appointments = new FakeAppointmentsRepository();
        notifications = new FakeNotificationRepository();
        cache = new FakeCacheProvider();
        users = new FakeUsersRepository();
        cancelAppointment = new CancelAppointmentService(appointments, notifications, cache, users);
        notify = jest.spyOn(notifications, 'create');
        invalidate = jest.spyOn(cache, 'invalidate');
        jest.spyOn(Date, 'now').mockReturnValue(deadline - HOUR);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('should save, invalidate the agenda of the day and then notify the provider', async () => {
        const { id } = await book();
        const save = jest.spyOn(appointments, 'cancel');

        await cancel(id);

        expect((await appointments.findById(id))?.canceledAt).toEqual(new Date(deadline - HOUR));
        expect(invalidate.mock.calls).toEqual([
            [providerAppointmentsCacheKey('provider', { year: 2020, month: 5, day: 10 })],
        ]);
        expect(notify.mock.calls).toEqual([
            [{
                recipient_id: 'provider',
                author_id: 'client',
                content: 'Agendamento de 10/05/2020 às 13:00 cancelado por: Um cliente',
            }],
        ]);
        const [saved, invalidated, notified] = [save, invalidate, notify].map(spy => spy.mock.invocationCallOrder[0]);
        expect(saved).toBeLessThan(invalidated);
        expect(invalidated).toBeLessThan(notified);
    });

    it('should use the day and the time of the business time zone', async () => {
        // 23h de 10/05 em São Paulo, já dia 11 em UTC.
        const { id } = await appointments.create({
            providerId: 'provider',
            userId: 'client',
            date: new Date('2020-05-11T02:00:00.000Z'),
        });

        await cancel(id);

        expect(invalidate).toHaveBeenCalledWith(
            providerAppointmentsCacheKey('provider', { year: 2020, month: 5, day: 10 }),
        );
        expect(notify).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'Agendamento de 10/05/2020 às 23:00 cancelado por: Um cliente' }),
        );
    });

    it('should accept exactly 2 hours before', async () => {
        const { id } = await book();
        jest.spyOn(Date, 'now').mockReturnValue(deadline);

        await cancel(id);

        expect((await appointments.findById(id))?.canceledAt).toEqual(new Date(deadline));
    });

    it.each([
        ['1 ms after the deadline', deadline + 1],
        ['at the scheduled time', date.getTime()],
        ['after the appointment', date.getTime() + 24 * HOUR],
    ])('should refuse %s', async (_, now) => {
        const { id } = await book();
        jest.spyOn(Date, 'now').mockReturnValue(now);

        await expect(cancel(id)).rejects.toMatchObject({
            message: 'Appointments can only be canceled up to 2 hours before the scheduled time',
            statusCode: 400,
        });
        expect((await appointments.findById(id))?.canceledAt).toBeNull();
        expect(invalidate).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();
    });

    it('should answer the same to a missing appointment and to someone else', async () => {
        const { id } = await book();
        const notFound = { message: 'Appointment not found', statusCode: 404 };

        await expect(cancel('missing')).rejects.toEqual(notFound);
        await expect(cancel(id, 'other-client')).rejects.toEqual(notFound);

        // Também depois do prazo e de cancelado: nada revela que o agendamento existe.
        jest.spyOn(Date, 'now').mockReturnValue(deadline + 1);
        await expect(cancel(id, 'other-client')).rejects.toEqual(notFound);
        jest.spyOn(Date, 'now').mockReturnValue(deadline);
        await cancel(id);
        await expect(cancel(id, 'other-client')).rejects.toEqual(notFound);
    });

    it('should change nothing when already canceled, even after the deadline', async () => {
        const { id } = await book();
        await cancel(id);
        jest.spyOn(Date, 'now').mockReturnValue(deadline + HOUR);

        await expect(cancel(id)).resolves.toBeUndefined();

        expect((await appointments.findById(id))?.canceledAt).toEqual(new Date(deadline - HOUR));
        expect(notify).toHaveBeenCalledTimes(1);
        expect(invalidate).toHaveBeenCalledTimes(1);
    });

    it('should notify only once when two requests race', async () => {
        const { id } = await book();
        const findById = jest.spyOn(appointments, 'findById');

        await Promise.all([cancel(id), cancel(id)]);

        // As duas passaram pela consulta prévia com o agendamento ainda ativo.
        const found = await Promise.all(findById.mock.results.map(({ value }) => value));
        expect(found.map(({ canceledAt }) => canceledAt)).toEqual([null, null]);
        expect(notify).toHaveBeenCalledTimes(1);
        expect(invalidate).toHaveBeenCalledTimes(1);
    });

    it('should keep the cancellation when the notification fails, without logging personal data', async () => {
        const { id } = await book();
        const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        notify.mockRejectedValueOnce(
            Object.assign(new Error('John Doe'), { name: 'QueryFailedError', code: '23503', parameters: ['John Doe'] }),
        );

        await expect(cancel(id)).resolves.toBeUndefined();

        expect((await appointments.findById(id))?.canceledAt).not.toBeNull();
        expect(invalidate).toHaveBeenCalledTimes(1);
        expect(log.mock.calls).toEqual([
            ['Failed to notify the provider about the canceled appointment:', 'QueryFailedError', '23503'],
        ]);
    });

    it('should name the client in the notification', async () => {
        const client = await users.create({ name: 'Maria Souza', email: 'maria@example.com', password: 'hash' });
        const { id } = await appointments.create({ providerId: 'provider', userId: client.id, date });

        await cancel(id, client.id);

        expect(notify).toHaveBeenCalledWith({
            recipient_id: 'provider',
            author_id: client.id,
            content: 'Agendamento de 10/05/2020 às 13:00 cancelado por: Maria Souza',
        });
    });

    it('should notify without the name when the client deletes the account before the notification', async () => {
        const client = await users.create({ name: 'Maria Souza', email: 'maria@example.com', password: 'hash' });
        const { id } = await appointments.create({ providerId: 'provider', userId: client.id, date });
        notify.mockResolvedValueOnce(undefined);

        await cancel(id, client.id);

        expect(notify).toHaveBeenCalledTimes(2);
        expect(notify).toHaveBeenLastCalledWith({
            recipient_id: 'provider',
            author_id: null,
            content: 'Agendamento de 10/05/2020 às 13:00 cancelado por: Um cliente',
        });
    });

    it('should still notify when searching for the client name fails', async () => {
        const { id } = await book();
        const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        jest.spyOn(users, 'findById').mockRejectedValueOnce(
            Object.assign(new Error('John Doe'), { name: 'QueryFailedError', code: '57P01' }),
        );

        await expect(cancel(id)).resolves.toBeUndefined();

        expect(notify).toHaveBeenCalledWith({
            recipient_id: 'provider',
            author_id: 'client',
            content: 'Agendamento de 10/05/2020 às 13:00 cancelado por: Um cliente',
        });
        expect(log.mock.calls).toEqual([
            ['Failed to find the author name for the notification:', 'QueryFailedError', '57P01'],
        ]);
    });

    it('should cancel without notifying when the provider was deleted', async () => {
        const appointment = await book();
        Object.assign(appointment, { providerId: null });

        await cancel(appointment.id);

        expect((await appointments.findById(appointment.id))?.canceledAt).not.toBeNull();
        expect(notify).not.toHaveBeenCalled();
        expect(invalidate).not.toHaveBeenCalled();
    });

    it('should not notify when saving fails', async () => {
        const { id } = await book();
        const failure = new Error('db down');
        jest.spyOn(appointments, 'cancel').mockRejectedValueOnce(failure);

        await expect(cancel(id)).rejects.toBe(failure);

        expect(notify).not.toHaveBeenCalled();
        expect(invalidate).not.toHaveBeenCalled();
    });

    describe('by the provider', () => {
        const cancelByProvider = (id: string) => cancel(id, 'provider');
        const stored = async (id: string) => {
            const { canceledAt, canceledByProvider } = (await appointments.findById(id)) as Appointment;
            return { canceledAt, canceledByProvider };
        };

        it('should save who canceled, invalidate the agenda and notify only the client', async () => {
            const { id } = await book();

            await cancelByProvider(id);

            expect(await stored(id)).toEqual({ canceledAt: new Date(deadline - HOUR), canceledByProvider: true });
            expect(invalidate.mock.calls).toEqual([
                [providerAppointmentsCacheKey('provider', { year: 2020, month: 5, day: 10 })],
            ]);
            expect(notify.mock.calls).toEqual([
                [{
                    recipient_id: 'client',
                    author_id: 'provider',
                    content: 'Seu horário de 10/05/2020 às 13:00 foi cancelado pelo cabeleireiro',
                }],
            ]);
        });

        it('should name the provider in the notification', async () => {
            const provider = await users.create({ name: ' Ana\n', email: 'ana@example.com', password: 'hash' });
            const { id } = await appointments.create({ providerId: provider.id, userId: 'client', date });

            await cancel(id, provider.id);

            expect(notify.mock.calls).toEqual([
                [{
                    recipient_id: 'client',
                    author_id: provider.id,
                    content: 'Seu horário de 10/05/2020 às 13:00 foi cancelado pelo cabeleireiro: Ana',
                }],
            ]);
        });

        it('should accept until 1 ms before the scheduled time', async () => {
            const { id } = await book();
            jest.spyOn(Date, 'now').mockReturnValue(date.getTime() - 1);

            await cancelByProvider(id);

            expect(await stored(id)).toMatchObject({ canceledByProvider: true });
        });

        it.each([
            ['at the scheduled time', date.getTime()],
            ['after it', date.getTime() + HOUR],
        ])('should refuse %s', async (_, now) => {
            const { id } = await book();
            jest.spyOn(Date, 'now').mockReturnValue(now);

            await expect(cancelByProvider(id)).rejects.toMatchObject({
                message: 'Appointments can only be canceled before the scheduled time',
                statusCode: 400,
            });
            expect(await stored(id)).toEqual({ canceledAt: null, canceledByProvider: false });
            expect(invalidate).not.toHaveBeenCalled();
            expect(notify).not.toHaveBeenCalled();
        });

        it.each([
            ['client', 'provider', false],
            ['provider', 'client', true],
            ['provider', 'provider', true],
        ])('should keep the cancellation by the %s when the %s repeats it later', async (first, second, canceledByProvider) => {
            const { id } = await book();
            await cancel(id, first);
            jest.spyOn(Date, 'now').mockReturnValue(date.getTime() + HOUR);

            await expect(cancel(id, second)).resolves.toBeUndefined();

            expect(await stored(id)).toEqual({ canceledAt: new Date(deadline - HOUR), canceledByProvider });
            expect(notify).toHaveBeenCalledTimes(1);
            expect(invalidate).toHaveBeenCalledTimes(1);
        });

        it.each([
            ['client', 'provider', 'provider', false],
            ['provider', 'client', 'client', true],
        ])('should have a single result when the %s races with the %s', async (first, second, recipient, canceledByProvider) => {
            const { id } = await book();
            const findById = jest.spyOn(appointments, 'findById');

            await Promise.all([cancel(id, first), cancel(id, second)]);

            const found = await Promise.all(findById.mock.results.map(({ value }) => value));
            expect(found.map(({ canceledAt }) => canceledAt)).toEqual([null, null]);
            expect(await stored(id)).toMatchObject({ canceledByProvider });
            expect(notify).toHaveBeenCalledTimes(1);
            expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipient_id: recipient }));
        });

        it('should cancel without notifying when the client was deleted', async () => {
            const appointment = await book();
            Object.assign(appointment, { userId: null });

            await cancelByProvider(appointment.id);

            expect(await stored(appointment.id)).toMatchObject({ canceledByProvider: true });
            expect(invalidate).toHaveBeenCalledTimes(1);
            expect(notify).not.toHaveBeenCalled();
        });

        it('should keep the cancellation when the notification fails', async () => {
            const { id } = await book();
            const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
            notify.mockRejectedValueOnce(Object.assign(new Error('John Doe'), { name: 'QueryFailedError', code: '23503' }));

            await expect(cancelByProvider(id)).resolves.toBeUndefined();

            expect(await stored(id)).toMatchObject({ canceledByProvider: true });
            expect(log.mock.calls).toEqual([
                ['Failed to notify the client about the canceled appointment:', 'QueryFailedError', '23503'],
            ]);
        });

        it('should apply the rule of the role in each appointment to who has both', async () => {
            const asProvider = await appointments.create({ providerId: 'both', userId: 'client', date });
            const asClient = await appointments.create({ providerId: 'provider', userId: 'both', date });
            jest.spyOn(Date, 'now').mockReturnValue(deadline + 1);

            await expect(cancel(asClient.id, 'both')).rejects.toMatchObject({ statusCode: 400 });
            await cancel(asProvider.id, 'both');

            expect(await stored(asClient.id)).toMatchObject({ canceledAt: null });
            expect(await stored(asProvider.id)).toMatchObject({ canceledByProvider: true });
        });
    });

    it.each(['client', 'other-client'])('should free the time to be booked again by %s', async userId => {
        const { id } = await book();
        await cancel(id);

        const again = await appointments.create({ providerId: 'provider', userId, date });

        expect(again.id).not.toBe(id);
        await expect(
            appointments.create({ providerId: 'provider', userId: 'third-client', date }),
        ).rejects.toMatchObject({ message: 'This appointment is already booked' });
    });
});
