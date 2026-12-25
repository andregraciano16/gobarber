import FakeAppointmentsRepository from '@modules/appointments/repositories/fakes/FakeAppointmentsRepository';
import ShowAccountDeletionService from './ShowAccountDeletionService';

describe('ShowAccountDeletion', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('should count only the next active appointments of each side', async () => {
        const at = (hour: number) => new Date(2020, 4, 10, hour);
        jest.spyOn(Date, 'now').mockReturnValue(at(12).getTime());
        const appointments = new FakeAppointmentsRepository();
        const book = (userId: string, providerId: string, hour: number) =>
            appointments.create({ userId, providerId, date: at(hour) });
        await book('user', 'provider', 12);
        await book('user', 'provider', 13);
        await book('client', 'user', 14);
        await book('client', 'user', 15);
        await book('client', 'provider', 16);
        const canceled = await book('client', 'user', 17);
        await appointments.cancelByProvider(canceled.id, 'user', at(12));

        const showAccountDeletion = new ShowAccountDeletionService(appointments);

        expect(await showAccountDeletion.execute({ userId: 'user' })).toEqual({ asClient: 1, asProvider: 2 });
        expect(await showAccountDeletion.execute({ userId: 'other' })).toEqual({ asClient: 0, asProvider: 0 });
    });
});
