import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import User from '@modules/users/infra/typeorm/entities/User';
import ListProviderDayAvailabilityService from './ListProviderDayAvailabilityService';

let fakeAppointmentsRepository: FakeAppointmentsRepository;
let listProviderDayAvailability: ListProviderDayAvailabilityService;

describe('ListProviderDayAvailabilityService', () => {

    beforeEach(() => {
        fakeAppointmentsRepository = new FakeAppointmentsRepository();
        const fakeUsersRepository = new FakeUsersRepository();
        // Nestes testes, qualquer id é de um barbeiro.
        jest.spyOn(fakeUsersRepository, 'findById').mockImplementation(async id =>
            Object.assign(new User(), { id, isProvider: true }),
        );
        listProviderDayAvailability = new ListProviderDayAvailabilityService(
            fakeAppointmentsRepository,
            fakeUsersRepository,
        );
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('should answer 404 to who is not a provider and to who does not exist, until promoted', async () => {
        const users = new FakeUsersRepository();
        const { id } = await users.create({ name: 'Client', email: 'client@example.com', password: '123456' });
        const service = new ListProviderDayAvailabilityService(fakeAppointmentsRepository, users);
        const list = (providerId: string) => service.execute({ providerId, year: 2020, month: 5, day: 20 });

        for (const providerId of [id, 'missing']) {
            await expect(list(providerId)).rejects.toMatchObject({ message: 'Provider not found', statusCode: 404 });
        }
        await users.promoteToProvider(id);
        await expect(list(id)).resolves.toHaveLength(10);
    });

    it('should be able to list day availability from provider', async () => {

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'User',
            date: new Date(2020, 4, 20, 14, 0, 0, 0),
        });

        await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'User',
            date: new Date(2020, 4, 20, 15, 0, 0, 0),
        });

        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 20, 11).getTime();
        });

        const availability =  await listProviderDayAvailability.execute({
            providerId: 'user',
            year: 2020,
            month: 5,
            day: 20,
        });

        expect(availability).toEqual(
            expect.arrayContaining([
                { hour: 8, available: false, date: new Date(2020, 4, 20, 8) },
                { hour: 9, available: false, date: new Date(2020, 4, 20, 9) },
                { hour: 10, available: false, date: new Date(2020, 4, 20, 10) },
                { hour: 13, available: true, date: new Date(2020, 4, 20, 13) },
                { hour: 14, available: false, date: new Date(2020, 4, 20, 14) },
                { hour: 15, available: false, date: new Date(2020, 4, 20, 15) },
                { hour: 16, available: true, date: new Date(2020, 4, 20, 16) },
            ])
        );

    });

    it('should ignore appointments canceled by the client, but not by the provider', async () => {
        const { id } = await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'client',
            date: new Date(2020, 4, 20, 14),
        });
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 20, 7).getTime());
        const isAvailable = async () => {
            const hours = await listProviderDayAvailability.execute({ providerId: 'user', year: 2020, month: 5, day: 20 });
            return hours.find(({ hour }) => hour === 14)?.available;
        };

        expect(await isAvailable()).toBe(false);
        await fakeAppointmentsRepository.cancel(id, 'client', new Date());
        expect(await isAvailable()).toBe(true);

        const again = await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'client',
            date: new Date(2020, 4, 20, 14),
        });
        await fakeAppointmentsRepository.cancelByProvider(again.id, 'user', new Date());
        expect(await isAvailable()).toBe(false);
    });

    it('should have no hour available on a closed day, keeping the instants', async () => {
        const now = new Date(2020, 4, 20, 7);
        jest.spyOn(Date, 'now').mockReturnValue(now.getTime());
        const list = (day: number, providerId = 'user') =>
            listProviderDayAvailability.execute({ providerId, year: 2020, month: 5, day });
        const open = await list(20);
        await fakeAppointmentsRepository.closeDay('user', '2020-05-20', now);

        expect(open.every(({ available }) => available)).toBe(true);
        expect(await list(20)).toEqual(open.map(hour => ({ ...hour, available: false })));
        for (const others of [await list(21), await list(20, 'other')]) {
            expect(others.every(({ available }) => available)).toBe(true);
        }
    });

    it('should return the exact instant of each hour in the business time zone', async () => {
        const availability = await listProviderDayAvailability.execute({
            providerId: 'user',
            year: 2020,
            month: 5,
            day: 20,
        });

        expect(JSON.parse(JSON.stringify(availability)).map(({ hour, date }: { hour: number; date: string }) => [hour, date])).toEqual([
            [8, '2020-05-20T11:00:00.000Z'],
            [9, '2020-05-20T12:00:00.000Z'],
            [10, '2020-05-20T13:00:00.000Z'],
            [11, '2020-05-20T14:00:00.000Z'],
            [12, '2020-05-20T15:00:00.000Z'],
            [13, '2020-05-20T16:00:00.000Z'],
            [14, '2020-05-20T17:00:00.000Z'],
            [15, '2020-05-20T18:00:00.000Z'],
            [16, '2020-05-20T19:00:00.000Z'],
            [17, '2020-05-20T20:00:00.000Z'],
        ]);
    });

    it('should follow the business day when it is already the next day in UTC', async () => {
        // 22h de 20/05 em São Paulo.
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2020-05-21T01:00:00.000Z'));

        const today = await listProviderDayAvailability.execute({ providerId: 'user', year: 2020, month: 5, day: 20 });
        const tomorrow = await listProviderDayAvailability.execute({ providerId: 'user', year: 2020, month: 5, day: 21 });

        expect(today.every(({ available }) => !available)).toBe(true);
        expect(tomorrow.every(({ available }) => available)).toBe(true);
    });

    // Aqui o UTC já está no dia (ou no ano) seguinte, e o negócio ainda não.
    it.each([
        ['21:30 de 31/12', '2027-01-01T00:30:00.000Z', false],
        ['23:30 de 31/12', '2027-01-01T02:30:00.000Z', false],
        ['00:30 de 01/01', '2027-01-01T03:30:00.000Z', true],
    ])('should turn the year in the business time zone at %s', async (_, now, isNewYear) => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse(now));

        const lastDay = await listProviderDayAvailability.execute({ providerId: 'user', year: 2026, month: 12, day: 31 });
        const firstDay = await listProviderDayAvailability.execute({ providerId: 'user', year: 2027, month: 1, day: 1 });

        expect(lastDay.some(({ available }) => available)).toBe(false);
        expect(firstDay.every(({ available }) => available)).toBe(true);
        expect(firstDay[0].date.toISOString()).toBe('2027-01-01T11:00:00.000Z');
        expect(new Date(Date.now()).getFullYear()).toBe(isNewYear ? 2027 : 2026);
    });

    it('should not fail when the date is missing', async () => {
        const availability = await listProviderDayAvailability.execute({ providerId: 'user', year: NaN, month: NaN, day: NaN });

        expect(JSON.parse(JSON.stringify(availability[0]))).toEqual({ hour: 8, available: false, date: null });
    });
})
