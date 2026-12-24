import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import ReopenDayService from './ReopenDayService';

const day = '2020-05-10';
const now = new Date(2020, 4, 10, 7);
const at = (hour: number) => new Date(2020, 4, 10, hour);

describe('ReopenDay', () => {
    let appointments: FakeAppointmentsRepository;
    let reopenDay: ReopenDayService;

    beforeEach(() => {
        appointments = new FakeAppointmentsRepository();
        reopenDay = new ReopenDayService(appointments);
    });

    it('should free the times canceled by the closing, but not the ones canceled one by one', async () => {
        const book = (hour: number) => appointments.create({ providerId: 'provider', userId: 'client', date: at(hour) });
        const [one, closed] = [await book(8), await book(9)];
        await appointments.cancelByProvider(one.id, 'provider', now);
        await appointments.closeDay('provider', day, now);
        await expect(book(9)).rejects.toMatchObject({ message: 'This appointment is already booked' });

        await reopenDay.execute({ providerId: 'provider', day });

        await expect(book(8)).rejects.toMatchObject({ message: 'This appointment is already booked' });
        // Nenhum corte volta: é preciso agendar de novo.
        expect((await appointments.findById(closed.id))?.canceledAt).toEqual(now);
        await expect(book(9)).resolves.toHaveProperty('id');
    });

    it('should reopen only that day of that provider, and accept a day already open', async () => {
        for (const [providerId, closedDay] of [['provider', day], ['provider', '2020-05-11'], ['other-provider', day]]) {
            await appointments.closeDay(providerId, closedDay, now);
        }

        await reopenDay.execute({ providerId: 'provider', day });
        await expect(reopenDay.execute({ providerId: 'provider', day })).resolves.toBeUndefined();

        expect(await appointments.isDayClosed('provider', day)).toBe(false);
        expect(await appointments.isDayClosed('provider', '2020-05-11')).toBe(true);
        expect(await appointments.isDayClosed('other-provider', day)).toBe(true);
    });
});
