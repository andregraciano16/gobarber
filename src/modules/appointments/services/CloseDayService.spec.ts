import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';
import CloseDayService from './CloseDayService';

let appointments: FakeAppointmentsRepository;
let users: FakeUsersRepository;
let closeDay: CloseDayService;
let notify: jest.SpyInstance;
let invalidate: jest.SpyInstance;

const day = '2020-05-10';
const at = (hour: number, date = 10) => new Date(2020, 4, date, hour);
const book = (hour: number, userId = 'client', providerId = 'provider') =>
    appointments.create({ providerId, userId, date: at(hour) });
const close = (providerId = 'provider', closedDay = day) => closeDay.execute({ providerId, day: closedDay });
const stored = async (id: string) => {
    const appointment = await appointments.findById(id);
    return [appointment?.canceledAt, appointment?.canceledByProvider, appointment?.slotReleased];
};

const ACTIVE = [null, false, false];

describe('CloseDay', () => {
    beforeEach(() => {
        appointments = new FakeAppointmentsRepository();
        users = new FakeUsersRepository();
        const notifications = new FakeNotificationRepository();
        const cache = new FakeCacheProvider();
        closeDay = new CloseDayService(appointments, notifications, cache, users);
        notify = jest.spyOn(notifications, 'create');
        invalidate = jest.spyOn(cache, 'invalidate');
        jest.spyOn(Date, 'now').mockReturnValue(at(12).getTime());
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('should close today, canceling only the next active appointments of the provider', async () => {
        const [next, started, alreadyStarted, otherProvider] = [
            await book(13), await book(11), await book(12), await book(13, 'other-client', 'other-provider'),
        ];
        const otherDay = await appointments.create({ providerId: 'provider', userId: 'client', date: at(8, 11) });

        await close();

        expect(await appointments.isDayClosed('provider', day)).toBe(true);
        expect(await stored(next.id)).toEqual([at(12), true, true]);
        for (const { id } of [started, alreadyStarted, otherProvider, otherDay]) {
            expect(await stored(id)).toEqual(ACTIVE);
        }
    });

    it('should save, invalidate the agenda of the day and then notify each client, in order', async () => {
        const provider = await users.create({ name: 'Ana', email: 'ana@example.com', password: 'hash' });
        await book(15, 'second', provider.id);
        await book(13, 'first', provider.id);
        const save = jest.spyOn(appointments, 'closeDay');

        await close(provider.id);

        expect(invalidate.mock.calls).toEqual([
            [providerAppointmentsCacheKey(provider.id, { year: 2020, month: 5, day: 10 })],
        ]);
        const author_id = provider.id;
        expect(notify.mock.calls).toEqual([
            [{ recipient_id: 'first', author_id, content: 'Seu horário de 10/05/2020 às 13:00 foi cancelado pelo cabeleireiro: Ana' }],
            [{ recipient_id: 'second', author_id, content: 'Seu horário de 10/05/2020 às 15:00 foi cancelado pelo cabeleireiro: Ana' }],
        ]);
        const [saved, invalidated, notified] = [save, invalidate, notify].map(spy => spy.mock.invocationCallOrder[0]);
        expect(saved).toBeLessThan(invalidated);
        expect(invalidated).toBeLessThan(notified);
    });

    it('should not notify again when repeated', async () => {
        const { id } = await book(13);
        await close();
        jest.spyOn(Date, 'now').mockReturnValue(at(12).getTime() + 1);

        await expect(close()).resolves.toBeUndefined();

        expect(await stored(id)).toEqual([at(12), true, true]);
        expect(notify).toHaveBeenCalledTimes(1);
    });

    it('should not change nor notify the ones canceled before', async () => {
        const [byClient, byProvider] = [await book(13), await book(14)];
        await appointments.cancel(byClient.id, 'client', at(9));
        await appointments.cancelByProvider(byProvider.id, 'provider', at(9));

        await close();

        expect(await stored(byClient.id)).toEqual([at(9), false, false]);
        expect(await stored(byProvider.id)).toEqual([at(9), true, false]);
        expect(notify).not.toHaveBeenCalled();
    });

    it('should skip only the notification of a deleted client', async () => {
        const deleted = await book(13);
        Object.assign(deleted, { userId: null });
        await book(14, 'other-client');

        await close();

        expect(await stored(deleted.id)).toEqual([at(12), true, true]);
        expect(notify.mock.calls.map(([{ recipient_id }]) => recipient_id)).toEqual(['other-client']);
    });

    it('should keep the day closed and notify the others when a notification fails', async () => {
        await book(13);
        await book(14, 'other-client');
        const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        notify.mockRejectedValueOnce(Object.assign(new Error('John Doe'), { name: 'QueryFailedError', code: '23503' }));

        await expect(close()).resolves.toBeUndefined();

        expect(await appointments.isDayClosed('provider', day)).toBe(true);
        expect(notify).toHaveBeenCalledTimes(2);
        expect(log.mock.calls).toEqual([
            ['Failed to notify the client about the canceled appointment:', 'QueryFailedError', '23503'],
        ]);
    });

    it('should not notify nor invalidate when saving fails', async () => {
        const failure = new Error('db down');
        jest.spyOn(appointments, 'closeDay').mockRejectedValueOnce(failure);

        await expect(close()).rejects.toBe(failure);

        expect(invalidate).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();
    });

    // Os dois primeiros são o mesmo dia em UTC, mas não em São Paulo. Sem 29/02 no ano seguinte, o limite é 28/02.
    it.each([
        ['2020-05-11T02:59:59.999Z', '2021-05-10', '2021-05-11'],
        ['2020-05-11T03:00:00.000Z', '2021-05-11', '2021-05-12'],
        ['2027-02-28T12:00:00.000Z', '2028-02-28', '2028-02-29'],
        ['2027-03-01T12:00:00.000Z', '2028-03-01', '2028-03-02'],
        ['2028-02-29T12:00:00.000Z', '2029-02-28', '2029-03-01'],
        ['2026-12-31T12:00:00.000Z', '2027-12-31', '2028-01-01'],
    ])('should accept, at %s, until %s, but not %s', async (now, last, tooFar) => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse(now));

        await close('provider', last);
        await expect(close('provider', tooFar)).rejects.toMatchObject({
            message: 'Days can only be closed up to 1 year ahead',
            statusCode: 400,
        });

        expect(await appointments.isDayClosed('provider', last)).toBe(true);
        expect(await appointments.isDayClosed('provider', tooFar)).toBe(false);
    });

    it('should accept a leap day within 1 year', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-03-01T12:00:00.000Z'));

        await close('provider', '2028-02-29');

        expect(await appointments.isDayClosed('provider', '2028-02-29')).toBe(true);
    });

    // 23h59 de 10/05 e 0h de 11/05 em São Paulo; em UTC já é dia 11 nos dois.
    it('should accept today until it ends in the business time zone', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2020-05-11T02:59:59.999Z'));
        await close();
        expect(await appointments.isDayClosed('provider', day)).toBe(true);

        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2020-05-11T03:00:00.000Z'));
        await expect(close('other-provider')).rejects.toMatchObject({
            message: 'Past days cannot be closed',
            statusCode: 400,
        });
        expect(await appointments.isDayClosed('other-provider', day)).toBe(false);
    });
});
