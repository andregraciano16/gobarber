import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import CreateAppointmentService from './CreateAppointmentService';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';
import AppError from '@shared/error/AppError';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeRedisClient from '@shared/container/providers/CacheProvider/fakes/FakeRedisClient';
import RedisCacheProvider from '@shared/container/providers/CacheProvider/implementations/RedisCacheProvider';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import User from '@modules/users/infra/typeorm/entities/User';

let fakeAppointmentRepository: FakeAppointmentsRepository;
let fakeNotificationRepository: FakeNotificationRepository;
let createAppointment: CreateAppointmentService;
let fakeCacheProvider: FakeCacheProvider;
let fakeUsersRepository: FakeUsersRepository;
let provider: User;

async function createProvider(name: string, email: string): Promise<User> {
    const user = await fakeUsersRepository.create({ name, email, password: '123456' });
    await fakeUsersRepository.promoteToProvider(user.id);
    return user;
}

describe('CreateAppointment', () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    beforeEach(async () => {
        fakeUsersRepository = new FakeUsersRepository();
        fakeAppointmentRepository = new FakeAppointmentsRepository(fakeUsersRepository);
        fakeNotificationRepository = new FakeNotificationRepository();
        fakeCacheProvider = new FakeCacheProvider();
        provider = await createProvider('Provider', 'provider@example.com');
        createAppointment = new CreateAppointmentService(
            fakeAppointmentRepository,
            fakeNotificationRepository,
            fakeCacheProvider,
            fakeUsersRepository,
            new FakeAttemptLimiterProvider(),
        );
    });

    it('should be able to create new appointment', async () => {
        
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });
        
        const appointment = await createAppointment.execute({
            date: new Date(2020, 4, 10, 13),
            userId: 'user',
            providerId: provider.id
        });

        expect(appointment).toHaveProperty('id');
        expect(appointment.providerId).toBe(provider.id);

        const persisted = await fakeAppointmentRepository.findByDate(
            new Date(2020, 4, 10, 13),
            provider.id,
        );
        expect(persisted).toBe(appointment);
        expect(persisted?.userId).toBe('user');

    });

    it('should notify the provider when an appointment is created', async () => {
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');

        await createAppointment.execute({
            date: new Date(2020, 4, 10, 13),
            userId: 'user',
            providerId: provider.id
        });

        expect(createNotification).toHaveBeenCalledWith({
            recipient_id: provider.id,
            author_id: 'user',
            content: 'Novo agendamento para 10/05/2020 às 13:00: Um cliente',
        });
        const notification = await createNotification.mock.results[0].value;
        expect(notification.id).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
        );
        expect(notification.read).toBe(false);
    });

    it('should not be able to create two appointments on the same time', async () => {
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });

        const appointmentDate = new Date(2020, 4, 10, 13);
        await createAppointment.execute({
            date: appointmentDate,
            userId: 'user',
            providerId: provider.id
        });

        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });

        const create = jest.spyOn(fakeAppointmentRepository, 'create');

        await expect(
            createAppointment.execute({
                date: appointmentDate,
                userId: 'user',
                providerId: provider.id
            }),
        ).rejects.toMatchObject({ message: 'This appointment is already booked' });
        expect(create).not.toHaveBeenCalled();
    });

    it('should create only one appointment when two requests race for the same time', async () => {
        const now = new Date(2020, 4, 10, 12).getTime();
        jest.spyOn(Date, 'now').mockReturnValue(now);
        const date = new Date(2020, 4, 10, 13);
        const findByDate = jest.spyOn(fakeAppointmentRepository, 'findByDate');
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');
        const invalidate = jest.spyOn(fakeCacheProvider, 'invalidate');

        const results = await Promise.allSettled([
            createAppointment.execute({ date, userId: 'user-1', providerId: provider.id }),
            createAppointment.execute({ date, userId: 'user-2', providerId: provider.id }),
        ]);

        // As duas passaram pela consulta prévia sem encontrar agendamento.
        expect(findByDate).toHaveBeenCalledTimes(2);
        expect(await findByDate.mock.results[0].value).toBeUndefined();
        expect(await findByDate.mock.results[1].value).toBeUndefined();

        const created = results.filter(result => result.status === 'fulfilled');
        const refused = results.filter(result => result.status === 'rejected');
        expect(created).toHaveLength(1);
        expect(refused).toHaveLength(1);
        expect(refused[0].reason).toBeInstanceOf(AppError);
        expect(refused[0].reason).toMatchObject({
            message: 'This appointment is already booked',
            statusCode: 400,
        });

        expect(createNotification).toHaveBeenCalledTimes(1);
        expect(invalidate).toHaveBeenCalledTimes(1);
    });

    it('should not be able to create two appointments for the same user on the same time', async () => {
        const now = new Date(2020, 4, 10, 12).getTime();
        jest.spyOn(Date, 'now').mockReturnValue(now);
        const otherProvider = await createProvider('Other Provider', 'other@example.com');
        await createAppointment.execute({
            date: new Date(2020, 4, 10, 13),
            userId: 'user',
            providerId: provider.id,
        });
        const create = jest.spyOn(fakeAppointmentRepository, 'create');
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');
        const invalidate = jest.spyOn(fakeCacheProvider, 'invalidate');

        // Os minutos não contam: a hora é a mesma.
        const promise = createAppointment.execute({
            date: new Date(2020, 4, 10, 13, 30),
            userId: 'user',
            providerId: otherProvider.id,
        });

        await expect(promise).rejects.toBeInstanceOf(AppError);
        await expect(promise).rejects.toMatchObject({
            message: 'You already have an appointment at this time',
            statusCode: 400,
        });
        expect(create).not.toHaveBeenCalled();
        expect(createNotification).not.toHaveBeenCalled();
        expect(invalidate).not.toHaveBeenCalled();
    });

    it('should report the provider as booked first when the user is also booked', async () => {
        const now = new Date(2020, 4, 10, 12).getTime();
        jest.spyOn(Date, 'now').mockReturnValue(now);
        const date = new Date(2020, 4, 10, 13);
        const otherProvider = await createProvider('Other Provider', 'other@example.com');
        await createAppointment.execute({ date, userId: 'user', providerId: provider.id });
        await createAppointment.execute({ date, userId: 'other-user', providerId: otherProvider.id });

        await expect(
            createAppointment.execute({ date, userId: 'user', providerId: otherProvider.id }),
        ).rejects.toMatchObject({ message: 'This appointment is already booked' });
    });

    it('should create only one appointment when the same user races for two providers', async () => {
        const now = new Date(2020, 4, 10, 12).getTime();
        jest.spyOn(Date, 'now').mockReturnValue(now);
        const date = new Date(2020, 4, 10, 13);
        const otherProvider = await createProvider('Other Provider', 'other@example.com');
        const findByDateFromUser = jest.spyOn(fakeAppointmentRepository, 'findByDateFromUser');
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');
        const invalidate = jest.spyOn(fakeCacheProvider, 'invalidate');

        const results = await Promise.allSettled([
            createAppointment.execute({ date, userId: 'user', providerId: provider.id }),
            createAppointment.execute({ date, userId: 'user', providerId: otherProvider.id }),
        ]);

        // As duas passaram pela consulta prévia sem encontrar agendamento.
        expect(findByDateFromUser).toHaveBeenCalledTimes(2);
        expect(await findByDateFromUser.mock.results[0].value).toBeUndefined();
        expect(await findByDateFromUser.mock.results[1].value).toBeUndefined();

        const created = results.filter(result => result.status === 'fulfilled');
        const refused = results.filter(result => result.status === 'rejected');
        expect(created).toHaveLength(1);
        expect(refused).toHaveLength(1);
        expect(refused[0].reason).toMatchObject({
            message: 'You already have an appointment at this time',
            statusCode: 400,
        });
        expect(createNotification).toHaveBeenCalledTimes(1);
        expect(invalidate).toHaveBeenCalledTimes(1);
    });

    it('should be able to create appointments for the same user on different times', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        const otherProvider = await createProvider('Other Provider', 'other@example.com');

        await createAppointment.execute({
            date: new Date(2020, 4, 10, 13),
            userId: 'user',
            providerId: provider.id,
        });
        const appointment = await createAppointment.execute({
            date: new Date(2020, 4, 10, 14),
            userId: 'user',
            providerId: otherProvider.id,
        });

        expect(appointment.userId).toBe('user');
    });

    it('should be able to create appointments on the same time with different users and providers', async () => {
        const now = new Date(2020, 4, 10, 12).getTime();
        jest.spyOn(Date, 'now').mockReturnValue(now);
        const date = new Date(2020, 4, 10, 13);
        const otherProvider = await createProvider('Other Provider', 'other@example.com');

        await createAppointment.execute({ date, userId: 'user', providerId: provider.id });
        const appointment = await createAppointment.execute({
            date,
            userId: 'other-user',
            providerId: otherProvider.id,
        });

        expect(appointment.providerId).toBe(otherProvider.id);
    });

    it('should ignore canceled appointments of the provider and of the user', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 10).getTime());
        const date = new Date(2020, 4, 10, 13);
        const book = () => createAppointment.execute({ date, userId: 'user', providerId: provider.id });
        const canceled = await book();
        await fakeAppointmentRepository.cancel(canceled.id, 'user', new Date());

        const appointment = await book();

        expect(appointment.id).not.toBe(canceled.id);
        await expect(book()).rejects.toMatchObject({ message: 'This appointment is already booked' });
    });

    it('should keep the time booked for everyone when the provider canceled, but free the user for another provider', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        const date = new Date(2020, 4, 10, 13);
        const otherProvider = await createProvider('Other provider', 'other-provider@example.com');
        const { id } = await createAppointment.execute({ date, userId: 'user', providerId: provider.id });
        await fakeAppointmentRepository.cancelByProvider(id, provider.id, new Date());

        for (const userId of ['user', 'other-user']) {
            await expect(createAppointment.execute({ date, userId, providerId: provider.id })).rejects.toMatchObject({
                message: 'This appointment is already booked',
                statusCode: 400,
            });
        }
        // A consulta prévia pode ter vindo antes do agendamento: a gravação também recusa.
        jest.spyOn(fakeAppointmentRepository, 'findByDate').mockResolvedValueOnce(undefined);
        await expect(
            createAppointment.execute({ date, userId: 'other-user', providerId: provider.id }),
        ).rejects.toMatchObject({ message: 'This appointment is already booked' });

        await expect(
            createAppointment.execute({ date, userId: 'user', providerId: otherProvider.id }),
        ).resolves.toMatchObject({ providerId: otherProvider.id });
    });

    it('should refuse a closed day as an already booked time, until it reopens', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        const book = (hour: number, day = 11) =>
            createAppointment.execute({ date: new Date(2020, 4, day, hour), userId: 'user', providerId: provider.id });
        const refused = { message: 'This appointment is already booked', statusCode: 400 };
        const create = jest.spyOn(fakeAppointmentRepository, 'create');
        await fakeAppointmentRepository.closeDay(provider.id, '2020-05-11', new Date(Date.now()));

        await expect(book(8)).rejects.toMatchObject(refused);
        await expect(book(17)).rejects.toMatchObject(refused);
        expect(create).not.toHaveBeenCalled();
        // O dia pode fechar depois da consulta prévia: a gravação também recusa.
        jest.spyOn(fakeAppointmentRepository, 'isDayClosed').mockResolvedValueOnce(false);
        await expect(book(8)).rejects.toMatchObject(refused);
        expect(create).toHaveBeenCalledTimes(1);

        await expect(book(8, 12)).resolves.toHaveProperty('id');
        await fakeAppointmentRepository.reopenDay(provider.id, '2020-05-11');
        await expect(book(8)).resolves.toHaveProperty('id');
    });

    describe('limit of appointments per user', () => {
        // Um horário diferente a cada chamada: das 8h às 17h, em dias seguidos.
        const slot = (index: number) => new Date(2020, 4, 11 + Math.floor(index / 10), 8 + (index % 10));
        const book = (index: number, userId = 'user') =>
            createAppointment.execute({ date: slot(index), userId, providerId: provider.id });
        const range = (length: number) => Array.from({ length }, (_, index) => index);

        beforeEach(() => {
            jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        });

        it('should save only 20 of 25 simultaneous requests, without affecting other users', async () => {
            const create = jest.spyOn(fakeAppointmentRepository, 'create');
            const notify = jest.spyOn(fakeNotificationRepository, 'create');
            const invalidate = jest.spyOn(fakeCacheProvider, 'invalidate');

            const results = await Promise.allSettled(range(25).map(index => book(index)));

            const refused = results.flatMap(result => (result.status === 'rejected' ? [result.reason] : []));
            expect(refused).toHaveLength(5);
            refused.forEach(reason => {
                expect(reason).toMatchObject({ statusCode: 429, message: 'Too many attempts', retryAfter: 3600 });
            });
            [create, notify, invalidate].forEach(spy => expect(spy).toHaveBeenCalledTimes(20));
            await expect(book(30, 'other-user')).resolves.toHaveProperty('id');
        });

        it('should not count refused requests', async () => {
            await book(0, 'other-user');
            await fakeAppointmentRepository.closeDay(provider.id, '2020-05-20', new Date(Date.now()));
            const closedDay = new Date(2020, 4, 20, 13);
            const past = new Date(2020, 4, 9, 13);
            const closed = new Date(2020, 4, 11, 7);

            for (let attempt = 0; attempt < 25; attempt += 1) {
                await expect(book(0)).rejects.toMatchObject({ statusCode: 400 });
                for (const date of [past, closed, closedDay]) {
                    await expect(
                        createAppointment.execute({ date, userId: 'user', providerId: provider.id }),
                    ).rejects.toMatchObject({ statusCode: 400 });
                }
            }

            const results = await Promise.allSettled(range(21).map(index => book(index + 1)));
            expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(20);
        });
    });

    it('should not be able to create an appointment on a past date', async () => {
       jest.spyOn(Date, 'now').mockImplementationOnce(() => {
           return new Date(2020, 4, 10, 12).getTime();
       });

        await expect(
            createAppointment.execute({
                date: new Date(2020, 4, 10 , 11),
                userId: 'user',
                providerId: provider.id
            }),
        ).rejects.toMatchObject({ message: "You cant't create an appointment on a past date. " });

    });
    
    it('should not be able to create an appointment with same user as provider', async () => {
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });
 
         await expect(
             createAppointment.execute({
                 date: new Date(2020, 4, 10 , 13),
                 userId: provider.id,
                 providerId: provider.id
             }),
         ).rejects.toMatchObject({ message: "You can't create appointment with yourself" });
 
     });

     it('should not be able to create an appointment before 8am and after 5pm', async () => {
        jest.spyOn(Date, 'now').mockImplementation(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });
 
         await expect(
             createAppointment.execute({
                 date: new Date(2020, 4, 11 , 7),
                 userId: 'user-id',
                 providerId: provider.id
             }),
         ).rejects.toMatchObject({ message: "You can't create an appointments between 8am and 5pm" });

         await expect(
            createAppointment.execute({
                date: new Date(2020, 4, 11 , 18),
                userId: 'user-id',
                providerId: provider.id
            }),
        ).rejects.toMatchObject({ message: "You can't create an appointments between 8am and 5pm" });
 
     });

    it('should apply the opening hours and the notification in the business time zone', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2020-05-10T15:00:00.000Z'));
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');
        const create = (date: string) =>
            createAppointment.execute({ date: new Date(date), userId: 'user', providerId: provider.id });

        await create('2020-05-11T11:00:00.000Z');
        await create('2020-05-11T20:00:00.000Z');
        for (const date of ['2020-05-11T10:00:00.000Z', '2020-05-11T21:00:00.000Z', '2020-05-12T00:00:00.000Z']) {
            await expect(create(date)).rejects.toMatchObject({
                message: "You can't create an appointments between 8am and 5pm",
            });
        }

        expect(createNotification.mock.calls.map(([{ content }]) => content)).toEqual([
            'Novo agendamento para 11/05/2020 às 08:00: Um cliente',
            'Novo agendamento para 11/05/2020 às 17:00: Um cliente',
        ]);
    });

    it('should not create a notification nor invalidate cache if saving the appointment fails', async () => {
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });
        const failure = new Error('db down');
        jest.spyOn(fakeAppointmentRepository, 'create').mockRejectedValueOnce(failure);
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');
        const invalidate = jest.spyOn(fakeCacheProvider, 'invalidate');

        await expect(
            createAppointment.execute({
                date: new Date(2020, 4, 10, 13),
                userId: 'user',
                providerId: provider.id,
            }),
        ).rejects.toBe(failure);

        expect(createNotification).not.toHaveBeenCalled();
        expect(invalidate).not.toHaveBeenCalled();
    });

    it('should invalidate the cached agenda even if the notification fails', async () => {
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });
        const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        jest.spyOn(fakeNotificationRepository, 'create').mockRejectedValueOnce(
            Object.assign(new Error('John Doe'), { name: 'QueryFailedError', code: '23503', parameters: ['John Doe'] }),
        );
        const invalidate = jest.spyOn(fakeCacheProvider, 'invalidate');

        await expect(
            createAppointment.execute({
                date: new Date(2020, 4, 10, 13),
                userId: 'user',
                providerId: provider.id,
            }),
        ).resolves.toHaveProperty('id');

        expect(log.mock.calls).toEqual([
            ['Failed to notify the provider about the new appointment:', 'QueryFailedError', '23503'],
        ]);

        expect(invalidate).toHaveBeenCalledWith(
            providerAppointmentsCacheKey(provider.id, { year: 2020, month: 5, day: 10 }),
        );
    });

    it('should name the client in the notification', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        const client = await fakeUsersRepository.create({
            name: 'Maria Souza',
            email: 'maria@example.com',
            password: '123456',
        });
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');

        await createAppointment.execute({ date: new Date(2020, 4, 10, 13), userId: client.id, providerId: provider.id });

        expect(createNotification).toHaveBeenCalledWith({
            recipient_id: provider.id,
            author_id: client.id,
            content: 'Novo agendamento para 10/05/2020 às 13:00: Maria Souza',
        });
    });

    it('should create and notify when searching for the client name fails', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const findById = fakeUsersRepository.findById.bind(fakeUsersRepository);
        jest.spyOn(fakeUsersRepository, 'findById').mockImplementation(async id => {
            if (id === 'user') {
                throw Object.assign(new Error('John Doe'), { name: 'QueryFailedError', code: '57P01' });
            }
            return findById(id);
        });
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');

        await expect(
            createAppointment.execute({ date: new Date(2020, 4, 10, 13), userId: 'user', providerId: provider.id }),
        ).resolves.toHaveProperty('id');

        expect(createNotification).toHaveBeenCalledWith({
            recipient_id: provider.id,
            author_id: 'user',
            content: 'Novo agendamento para 10/05/2020 às 13:00: Um cliente',
        });
        expect(log.mock.calls).toEqual([
            ['Failed to find the author name for the notification:', 'QueryFailedError', '57P01'],
        ]);
    });

    it('should not be able to create an appointment with a non-existing provider', async () => {
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });
        const createAppointmentSpy = jest.spyOn(fakeAppointmentRepository, 'create');
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');
        const invalidate = jest.spyOn(fakeCacheProvider, 'invalidate');

        const promise = createAppointment.execute({
            date: new Date(2020, 4, 10, 13),
            userId: 'user',
            providerId: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
        });

        await expect(promise).rejects.toBeInstanceOf(AppError);
        await expect(promise).rejects.toMatchObject({
            message: 'Provider not found',
            statusCode: 400,
        });

        expect(createAppointmentSpy).not.toHaveBeenCalled();
        expect(createNotification).not.toHaveBeenCalled();
        expect(invalidate).not.toHaveBeenCalled();
    });

    it('should refuse who is not a provider before a booked time or a closed day, without counting', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        const book = (hour: number, day = 11) =>
            createAppointment.execute({ date: new Date(2020, 4, day, hour), userId: 'user', providerId: provider.id });
        await book(13);
        await fakeAppointmentRepository.closeDay(provider.id, '2020-05-12', new Date(Date.now()));
        fakeUsersRepository.setProvider(provider.id, false);
        const create = jest.spyOn(fakeAppointmentRepository, 'create');

        for (let attempt = 0; attempt < 25; attempt += 1) {
            for (const promise of [book(13), book(14), book(13, 12)]) {
                await expect(promise).rejects.toMatchObject({ message: 'Provider not found', statusCode: 400 });
            }
        }

        expect(create).not.toHaveBeenCalled();
        await fakeUsersRepository.promoteToProvider(provider.id);
        await expect(book(14)).resolves.toHaveProperty('id');
    });

    it('should refuse who stops being a provider after the previous check, without notifying', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');
        jest.spyOn(fakeAppointmentRepository, 'findByDateFromUser').mockImplementationOnce(async () => {
            await fakeAppointmentRepository.removeProvider(provider.id, new Date(Date.now()));
            return undefined;
        });

        await expect(
            createAppointment.execute({ date: new Date(2020, 4, 10, 13), userId: 'user', providerId: provider.id }),
        ).rejects.toMatchObject({ message: 'Provider not found', statusCode: 400 });
        expect(createNotification).not.toHaveBeenCalled();
    });

    it.each([
        ['client', { message: 'Invalid JWT token', statusCode: 401 }],
        ['provider', { message: 'Provider not found', statusCode: 400 }],
    ])('should refuse when the %s deletes the account after the previous check, without notifying', async (who, refused) => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        const client = await fakeUsersRepository.create({ name: 'Maria', email: 'maria@example.com', password: '123456' });
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create');
        jest.spyOn(fakeAppointmentRepository, 'findByDateFromUser').mockImplementationOnce(async () => {
            await fakeAppointmentRepository.deleteUser(who === 'client' ? client.id : provider.id, '123456', new Date(Date.now()));
            return undefined;
        });

        await expect(
            createAppointment.execute({ date: new Date(2020, 4, 10, 13), userId: client.id, providerId: provider.id }),
        ).rejects.toMatchObject(refused);
        expect(createNotification).not.toHaveBeenCalled();
    });

    it('should not notify when the client deletes the account before the notification', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        const createNotification = jest.spyOn(fakeNotificationRepository, 'create').mockResolvedValueOnce(undefined);

        await createAppointment.execute({ date: new Date(2020, 4, 10, 13), userId: 'user', providerId: provider.id });

        expect(createNotification).toHaveBeenCalledTimes(1);
    });

    it('should let a provider book with another one', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        const otherProvider = await createProvider('Other Provider', 'other@example.com');

        await expect(
            createAppointment.execute({
                date: new Date(2020, 4, 10, 13),
                userId: otherProvider.id,
                providerId: provider.id,
            }),
        ).resolves.toMatchObject({ userId: otherProvider.id });
    });

    it('should create the appointment with Redis down', async () => {
        jest.spyOn(Date, 'now').mockReturnValue(new Date(2020, 4, 10, 12).getTime());
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const client = new FakeRedisClient();
        const service = new CreateAppointmentService(
            fakeAppointmentRepository,
            fakeNotificationRepository,
            new RedisCacheProvider(client.asRedis()),
            fakeUsersRepository,
            new FakeAttemptLimiterProvider(),
        );
        client.disconnect();

        const appointment = await service.execute({
            date: new Date(2020, 4, 10, 13),
            userId: 'user',
            providerId: provider.id,
        });

        expect(await fakeAppointmentRepository.findByDate(new Date(2020, 4, 10, 13), provider.id)).toBe(appointment);
    });

})
