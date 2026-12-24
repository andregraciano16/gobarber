import User from '@modules/users/infra/typeorm/entities/User';
import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import ListUserAppointmentsService from './ListUserAppointmentsService';

let appointments: FakeAppointmentsRepository;
let listUserAppointments: ListUserAppointmentsService;

const now = new Date(2020, 4, 10, 12).getTime();
const book = (date: Date, userId = 'client') => appointments.create({ providerId: 'provider', userId, date });

describe('ListUserAppointments', () => {
    beforeEach(() => {
        appointments = new FakeAppointmentsRepository();
        listUserAppointments = new ListUserAppointmentsService(appointments);
        jest.spyOn(Date, 'now').mockReturnValue(now);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('should list only the next active appointments of the user, in order', async () => {
        const last = await book(new Date(2020, 4, 12, 8));
        const first = await book(new Date(now + 1));
        await book(new Date(now));
        await book(new Date(2020, 4, 9, 8));
        await book(new Date(2020, 4, 11, 8), 'other-client');
        const canceled = await book(new Date(2020, 4, 11, 9));
        await appointments.cancel(canceled.id, 'client', new Date(now));

        const list = await listUserAppointments.execute({ userId: 'client' });

        expect(list.map(({ id }) => id)).toEqual([first.id, last.id]);
    });

    it('should return the business day and time and only public data of the provider', async () => {
        const appointment = await book(new Date('2020-05-12T02:00:00.000Z'));
        appointment.provider = Object.assign(new User(), {
            id: 'provider',
            name: 'John Doe',
            email: 'johndoe@example.com',
            password: '123456',
            avatar: 'avatar.png',
        });

        expect(await listUserAppointments.execute({ userId: 'client' })).toEqual([
            {
                id: appointment.id,
                date: appointment.date,
                local_date: '2020-05-11',
                time: '23:00',
                cancelable: true,
                provider: { id: 'provider', name: 'John Doe', avatar_url: appointment.provider.avatarUrl },
            },
        ]);
    });

    it('should return a null provider when it was deleted', async () => {
        await book(new Date(2020, 4, 11, 8));

        expect(await listUserAppointments.execute({ userId: 'client' })).toMatchObject([{ provider: null }]);
    });

    describe('including the appointments canceled by the provider', () => {
        const list = () => listUserAppointments.execute({ userId: 'client', includeCanceled: true });
        const bookCanceled = async (date: Date, canceledAt = new Date(now), userId = 'client') => {
            const appointment = await book(date, userId);
            await appointments.cancelByProvider(appointment.id, 'provider', canceledAt);
            return appointment;
        };

        it('should keep them out, without the new field, when not asked', async () => {
            await bookCanceled(new Date(2020, 4, 11, 8));
            const active = await book(new Date(2020, 4, 12, 8));

            for (const includeCanceled of [undefined, false]) {
                const [item, ...others] = await listUserAppointments.execute({ userId: 'client', includeCanceled });
                expect(others).toEqual([]);
                expect(item.id).toBe(active.id);
                expect(Object.keys(item)).toEqual(['id', 'date', 'local_date', 'time', 'cancelable', 'provider']);
            }
        });

        it('should list them since the start of today in the business time zone, in order', async () => {
            const tomorrow = await bookCanceled(new Date(2020, 4, 11, 8));
            const active = await book(new Date(2020, 4, 10, 15));
            // 0h de 10/05 em São Paulo.
            const startOfToday = await bookCanceled(new Date('2020-05-10T03:00:00.000Z'));
            await bookCanceled(new Date('2020-05-10T02:59:59.999Z'));
            await bookCanceled(new Date(2020, 4, 11, 9), new Date(now), 'other-client');
            await book(new Date(2020, 4, 10, 11));
            const byClient = await book(new Date(2020, 4, 11, 10));
            await appointments.cancel(byClient.id, 'client', new Date(now));

            expect((await list()).map(item => [item.id, item.canceled_by_provider, item.cancelable])).toEqual([
                [startOfToday.id, true, false],
                [active.id, false, true],
                [tomorrow.id, true, false],
            ]);
        });

        it('should list the active one first at the same time', async () => {
            const date = new Date(2020, 4, 11, 8);
            const canceled = await bookCanceled(date);
            const active = await appointments.create({ providerId: 'other-provider', userId: 'client', date });

            expect((await list()).map(({ id }) => id)).toEqual([active.id, canceled.id]);
        });
    });

    it('should be cancelable up to exactly 2 hours before', async () => {
        const deadline = now + 2 * 60 * 60 * 1000;
        await book(new Date(deadline - 1));
        await book(new Date(deadline));

        const list = await listUserAppointments.execute({ userId: 'client' });

        expect(list.map(({ cancelable }) => cancelable)).toEqual([false, true]);
    });
});
