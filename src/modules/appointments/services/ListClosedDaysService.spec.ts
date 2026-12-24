import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import ListClosedDaysService from './ListClosedDaysService';

describe('ListClosedDays', () => {
    it('should list only the closed days of the provider in the month, in order', async () => {
        const appointments = new FakeAppointmentsRepository();
        const listClosedDays = new ListClosedDaysService(appointments);
        const now = new Date(2020, 3, 1);
        for (const day of ['2020-05-31', '2020-05-02', '2020-04-30', '2020-06-01', '2021-05-10']) {
            await appointments.closeDay('provider', day, now);
        }
        await appointments.closeDay('other-provider', '2020-05-15', now);

        expect(await listClosedDays.execute({ providerId: 'provider', year: 2020, month: 5 })).toEqual([
            '2020-05-02',
            '2020-05-31',
        ]);
        expect(await listClosedDays.execute({ providerId: 'provider', year: 2020, month: 7 })).toEqual([]);
    });
});
