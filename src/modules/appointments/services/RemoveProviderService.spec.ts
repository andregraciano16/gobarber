import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import RemoveProviderService from './RemoveProviderService';

const email = 'ana@example.com';

describe('RemoveProviderService', () => {
    let fakeUsersRepository: FakeUsersRepository;
    let fakeAppointmentsRepository: FakeAppointmentsRepository;
    let removeProvider: RemoveProviderService;
    let id: string;

    const isProvider = async () => (await fakeUsersRepository.findById(id))?.isProvider;
    const book = (hour: number) =>
        fakeAppointmentsRepository.create({ providerId: id, userId: 'client', date: new Date(2020, 4, 10, hour) });

    beforeEach(async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        fakeUsersRepository = new FakeUsersRepository();
        fakeAppointmentsRepository = new FakeAppointmentsRepository(fakeUsersRepository);
        removeProvider = new RemoveProviderService(fakeUsersRepository, fakeAppointmentsRepository);
        ({ id } = await fakeUsersRepository.create({ name: 'Ana', email, password: '123456' }));
        await fakeUsersRepository.promoteToProvider(id);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('should remove, whatever the case of the email, and tell when nothing changed', async () => {
        await expect(removeProvider.execute({ email: 'ANA@Example.com' })).resolves.toMatchObject({
            user: { id },
            changed: true,
            activeAppointments: 0,
        });
        expect(await isProvider()).toBe(false);
        await expect(removeProvider.execute({ email })).resolves.toMatchObject({ changed: false, activeAppointments: 0 });
    });

    it('should refuse while there are next active appointments, ignoring the started and the canceled ones', async () => {
        await book(11);
        await book(12);
        const canceled = await book(13);
        await fakeAppointmentsRepository.cancel(canceled.id, 'client', new Date());
        const active = [await book(14), await book(15)];

        await expect(removeProvider.execute({ email })).resolves.toMatchObject({ changed: false, activeAppointments: 2 });
        expect(await isProvider()).toBe(true);

        for (const appointment of active) {
            await fakeAppointmentsRepository.cancelByProvider(appointment.id, id, new Date());
        }
        await expect(removeProvider.execute({ email })).resolves.toMatchObject({ changed: true });
        expect(await isProvider()).toBe(false);
    });

    it('should refuse who deletes the account after the search', async () => {
        const findByEmail = fakeUsersRepository.findByEmail.bind(fakeUsersRepository);
        jest.spyOn(fakeUsersRepository, 'findByEmail').mockImplementationOnce(async address => {
            const user = await findByEmail(address);
            fakeUsersRepository.deleteUser(id);
            return user;
        });

        await expect(removeProvider.execute({ email })).rejects.toMatchObject({ statusCode: 404 });
    });

    it('should refuse an email without user', async () => {
        await expect(removeProvider.execute({ email: 'bia@example.com' })).rejects.toMatchObject({ statusCode: 404 });
    });
});
