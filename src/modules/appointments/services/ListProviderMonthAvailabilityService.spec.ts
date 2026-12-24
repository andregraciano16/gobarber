import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import User from '@modules/users/infra/typeorm/entities/User';
import ListProviderMonthAvailabilityService from './ListProviderMonthAvailabilityService';

let fakeAppointmentsRepository: FakeAppointmentsRepository;
let listProviderMonthAvailability: ListProviderMonthAvailabilityService;

describe('ListProviderMonthAvailabilityService', () => {

    beforeEach(() => {
        fakeAppointmentsRepository = new FakeAppointmentsRepository();
        const fakeUsersRepository = new FakeUsersRepository();
        // Nestes testes, qualquer id é de um barbeiro.
        jest.spyOn(fakeUsersRepository, 'findById').mockImplementation(async id =>
            Object.assign(new User(), { id, isProvider: true }),
        );
        listProviderMonthAvailability = new ListProviderMonthAvailabilityService(
            fakeAppointmentsRepository,
            fakeUsersRepository,
        );
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('should answer 404 to who is not a provider and to who does not exist, until promoted', async () => {
        const users = new FakeUsersRepository();
        const { id } = await users.create({ name: 'Client', email: 'client@example.com', password: '123456' });
        const service = new ListProviderMonthAvailabilityService(fakeAppointmentsRepository, users);
        const list = (providerId: string) => service.execute({ providerId, year: 2020, month: 5 });

        for (const providerId of [id, 'missing']) {
            await expect(list(providerId)).rejects.toMatchObject({ message: 'Provider not found', statusCode: 404 });
        }
        await users.promoteToProvider(id);
        await expect(list(id)).resolves.toHaveLength(31);
    });

    it('should be able to list month availability from provider', async () => {
        // O servico usa new Date(); fixa o "agora" para o teste ser deterministico.
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2020, 4, 10, 11).getTime());

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 8, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 9, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 10, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 11, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 12, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 13, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 14, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 15, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 16, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 17, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 21, 8, 0, 0, 0),
        });

        const availability =  await listProviderMonthAvailability.execute({
            providerId: 'user',
            year: 2020,
            month: 5,
        });

        expect(availability).toEqual(
            expect.arrayContaining([
                { day: 19, available: true },
                { day: 20, available: false },
                { day: 21, available: true },
                { day: 22, available: true },
            ])
        );

    });

    it('should ignore appointments canceled by the client, but not by the provider', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2020, 4, 10, 11));
        const appointments = await Promise.all(
            Array.from({ length: 10 }, (_, index) =>
                fakeAppointmentsRepository.create({
                    providerId: 'user',
                    userId: 'client',
                    date: new Date(2020, 4, 20, 8 + index),
                }),
            ),
        );
        const day20 = async () => (await listProviderMonthAvailability.execute({ providerId: 'user', year: 2020, month: 5 }))[19];

        await fakeAppointmentsRepository.cancelByProvider(appointments[1].id, 'user', new Date());
        expect(await day20()).toEqual({ day: 20, available: false });
        await fakeAppointmentsRepository.cancel(appointments[0].id, 'client', new Date());
        expect(await day20()).toEqual({ day: 20, available: true });
    });

    it('should have only the closed days of the provider unavailable', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2020, 3, 30));
        for (const [providerId, day] of [['user', '2020-05-01'], ['user', '2020-05-31'], ['user', '2020-06-02'], ['other', '2020-05-15']]) {
            await fakeAppointmentsRepository.closeDay(providerId, day, new Date());
        }

        const availability = await listProviderMonthAvailability.execute({ providerId: 'user', year: 2020, month: 5 });

        expect(availability.filter(({ available }) => !available).map(({ day }) => day)).toEqual([1, 31]);
    });

    it('should keep the last day available until it ends in the business time zone', async () => {
        jest.useFakeTimers();
        const lastDay = async () => (await listProviderMonthAvailability.execute({ providerId: 'user', year: 2020, month: 5 }))[30];

        // 23h de 31/05 e 0h de 01/06 em São Paulo.
        jest.setSystemTime(new Date('2020-06-01T02:00:00.000Z'));
        expect(await lastDay()).toEqual({ day: 31, available: true });

        jest.setSystemTime(new Date('2020-06-01T03:00:00.000Z'));
        expect(await lastDay()).toEqual({ day: 31, available: false });
    });
})
