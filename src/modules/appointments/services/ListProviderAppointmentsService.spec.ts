import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import ListProviderAppointmentsService from './ListProviderAppointmentsService';
import User from '@modules/users/infra/typeorm/entities/User';
import CreateAppointmentService from './CreateAppointmentService';
import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';

let fakeAppointmentsRepository: FakeAppointmentsRepository;
let fakeCacheProvider: FakeCacheProvider;
let listProviderAppointmentsService: ListProviderAppointmentsService;

describe('ListProviderAppointments', () => {

    beforeEach(() => {
        fakeAppointmentsRepository = new FakeAppointmentsRepository();
        fakeCacheProvider = new FakeCacheProvider();
        listProviderAppointmentsService = new ListProviderAppointmentsService(fakeAppointmentsRepository, fakeCacheProvider);
    });

    it('should be able to list the appointments on a specific day', async () => {

        const appointment1 = await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 8, 0, 0),
        });

        const appointment2 = await fakeAppointmentsRepository.create({
            providerId: 'user',
            userId: 'user',
            date: new Date(2020, 4, 20, 9, 0, 0),
        });

        const appointments =  await listProviderAppointmentsService.execute({
            providerId: 'user',
            year: 2020,
            month: 5,
            day: 20,
        });

        expect(appointments).toEqual([
            { id: appointment1.id, date: appointment1.date, time: '08:00', user: null },
            { id: appointment2.id, date: appointment2.date, time: '09:00', user: null },
        ]);

    });

    const day = { providerId: 'provider', year: 2020, month: 5, day: 20 };

    const createWithClient = async () => {
        const appointment = await fakeAppointmentsRepository.create({
            providerId: 'provider',
            userId: 'client',
            date: new Date(2020, 4, 20, 8, 0, 0),
        });
        appointment.user = Object.assign(new User(), {
            id: 'client',
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
            avatar: 'avatar.png',
        });
        return appointment;
    };

    it('should return only public data of the client, from the database and from the cache', async () => {
        const { id, date, user } = await createWithClient();
        const findAll = jest.spyOn(fakeAppointmentsRepository, 'findAllInDayFromProvider');
        const expected = [{ id, date, time: '08:00', user: { id: 'client', name: 'John Doe', avatar_url: user.avatarUrl } }];

        expect(await listProviderAppointmentsService.execute(day)).toEqual(expected);
        // O cache guarda JSON: a data volta como texto, igual à resposta HTTP.
        expect(await listProviderAppointmentsService.execute(day)).toEqual(JSON.parse(JSON.stringify(expected)));
        expect(findAll).toHaveBeenCalledTimes(1);
    });

    it('should ignore lists cached before the emails were hidden', async () => {
        await fakeCacheProvider.save('provider-appointments:provider:2020-5-20', [
            { id: 'old', user: { name: 'John Doe', email: 'johndoe@exemple.com' } },
        ]);

        expect(await listProviderAppointmentsService.execute(day)).toEqual([]);
    });

    it('should ignore lists cached before the time was included', async () => {
        const { id } = await createWithClient();
        await fakeCacheProvider.save('provider-appointments:public:provider:2020-5-20', [{ id: 'old', user: null }]);

        expect(await listProviderAppointmentsService.execute(day)).toMatchObject([{ id, time: '08:00' }]);
    });

    it('should return the time in the business time zone', async () => {
        await fakeAppointmentsRepository.create({
            providerId: 'provider',
            userId: 'client',
            date: new Date('2020-05-20T20:00:00.000Z'),
        });

        expect(await listProviderAppointmentsService.execute(day)).toMatchObject([{ time: '17:00' }]);
    });

    it('should show a new appointment even with the day already cached', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 20, 7, 0, 0).getTime());
        const fakeUsersRepository = new FakeUsersRepository();
        const provider = await fakeUsersRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        const createAppointment = new CreateAppointmentService(fakeAppointmentsRepository, new FakeNotificationRepository(), fakeCacheProvider, fakeUsersRepository);
        const providerDay = { ...day, providerId: provider.id };

        expect(await listProviderAppointmentsService.execute(providerDay)).toEqual([]);

        const { id } = await createAppointment.execute({
            providerId: provider.id,
            userId: 'client',
            date: new Date(2020, 4, 20, 8, 0, 0),
        });

        expect(await listProviderAppointmentsService.execute(providerDay)).toMatchObject([{ id }]);
    });
})
