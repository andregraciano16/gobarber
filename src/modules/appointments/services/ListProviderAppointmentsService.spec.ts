import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import ListProviderAppointmentsService from './ListProviderAppointmentsService';
import User from '@modules/users/infra/typeorm/entities/User';
import CreateAppointmentService from './CreateAppointmentService';
import CancelAppointmentService from './CancelAppointmentService';
import CloseDayService from './CloseDayService';
import ReleaseAppointmentService from './ReleaseAppointmentService';
import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';

let fakeAppointmentsRepository: FakeAppointmentsRepository;
let fakeCacheProvider: FakeCacheProvider;
let listProviderAppointmentsService: ListProviderAppointmentsService;

describe('ListProviderAppointments', () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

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
            { id: appointment1.id, date: appointment1.date, time: '08:00', canceled_at: null, canceled_by_provider: false, slot_released: false, user: null },
            { id: appointment2.id, date: appointment2.date, time: '09:00', canceled_at: null, canceled_by_provider: false, slot_released: false, user: null },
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
        const expected = [{ id, date, time: '08:00', canceled_at: null, canceled_by_provider: false, slot_released: false, user: { id: 'client', name: 'John Doe', avatar_url: user?.avatarUrl } }];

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

    it('should ignore lists cached before the canceled appointments were included', async () => {
        const { id } = await createWithClient();
        await fakeCacheProvider.save('provider-appointments:v2:America/Sao_Paulo:provider:2020-5-20', [{ id: 'old' }]);

        expect(await listProviderAppointmentsService.execute(day)).toMatchObject([{ id, canceled_at: null }]);
    });

    it('should list the active appointment before the canceled ones, from the last canceled to the first', async () => {
        const at = (hour: number) => new Date(2020, 4, 20, hour);
        const create = (hour: number, userId: string) =>
            fakeAppointmentsRepository.create({ providerId: 'provider', userId, date: at(hour) });
        const createCanceled = async (hour: number, userId: string, canceledAt: Date) => {
            const { id } = await create(hour, userId);
            await fakeAppointmentsRepository.cancel(id, userId, canceledAt);
            return id;
        };

        const nextHour = await create(10, 'client');
        const older = await createCanceled(9, 'client', at(5));
        const newer = await createCanceled(9, 'other-client', at(6));
        const active = await create(9, 'client');
        const firstHour = await createCanceled(8, 'client', at(4));

        const appointments = await listProviderAppointmentsService.execute(day);

        expect(appointments.map(({ id, canceled_at }) => [id, canceled_at])).toEqual([
            [firstHour, at(4)],
            [active.id, null],
            [newer, at(6)],
            [older, at(5)],
            [nextHour.id, null],
        ]);
    });

    it('should ignore lists cached before the released times were included', async () => {
        const { id } = await createWithClient();
        await fakeCacheProvider.save('provider-appointments:v3:America/Sao_Paulo:provider:2020-5-20', [{ id: 'old' }]);

        expect(await listProviderAppointmentsService.execute(day)).toMatchObject([{ id, slot_released: false }]);
    });

    it('should tell which times were released, even with the day already cached', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 20, 5).getTime());
        const released = async () => (await listProviderAppointmentsService.execute(day)).map(item => item.slot_released);
        const [first] = await Promise.all([8, 9].map(hour =>
            fakeAppointmentsRepository.create({ providerId: 'provider', userId: 'client', date: new Date(2020, 4, 20, hour) }),
        ));
        await fakeAppointmentsRepository.cancelByProvider(first.id, 'provider', new Date());
        expect(await released()).toEqual([false, false]);

        await new ReleaseAppointmentService(fakeAppointmentsRepository, fakeCacheProvider)
            .execute({ appointmentId: first.id, providerId: 'provider' });
        expect(await released()).toEqual([true, false]);

        await new CloseDayService(fakeAppointmentsRepository, new FakeNotificationRepository(), fakeCacheProvider, new FakeUsersRepository())
            .execute({ providerId: 'provider', day: '2020-05-20' });
        expect(await released()).toEqual([true, true]);
    });

    it('should tell who canceled, even with the day already cached', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 20, 5).getTime());
        const cancelAppointment = new CancelAppointmentService(
            fakeAppointmentsRepository, new FakeNotificationRepository(), fakeCacheProvider, new FakeUsersRepository(),
        );
        const [byClient, byProvider] = await Promise.all([8, 9].map(hour =>
            fakeAppointmentsRepository.create({ providerId: 'provider', userId: 'client', date: new Date(2020, 4, 20, hour) }),
        ));
        const canceledByProvider = async () =>
            (await listProviderAppointmentsService.execute(day)).map(item => [!!item.canceled_at, item.canceled_by_provider]);
        expect(await canceledByProvider()).toEqual([[false, false], [false, false]]);

        await cancelAppointment.execute({ appointmentId: byClient.id, userId: 'client' });
        await cancelAppointment.execute({ appointmentId: byProvider.id, userId: 'provider' });

        expect(await canceledByProvider()).toEqual([[true, false], [true, true]]);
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
        await fakeUsersRepository.promoteToProvider(provider.id);
        const createAppointment = new CreateAppointmentService(fakeAppointmentsRepository, new FakeNotificationRepository(), fakeCacheProvider, fakeUsersRepository, new FakeAttemptLimiterProvider());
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
