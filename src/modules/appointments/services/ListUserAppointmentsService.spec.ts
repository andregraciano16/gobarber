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

    it('should be cancelable up to exactly 2 hours before', async () => {
        const deadline = now + 2 * 60 * 60 * 1000;
        await book(new Date(deadline - 1));
        await book(new Date(deadline));

        const list = await listUserAppointments.execute({ userId: 'client' });

        expect(list.map(({ cancelable }) => cancelable)).toEqual([false, true]);
    });
});
