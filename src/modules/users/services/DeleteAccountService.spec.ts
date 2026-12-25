import FakeAppointmentsRepository from '@modules/appointments/repositories/fakes/FakeAppointmentsRepository';
import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import providerAppointmentsCacheKey from '@modules/appointments/utils/providerAppointmentsCacheKey';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeStorageProvider from '@shared/container/providers/StorageProvider/fakes/FakeSotrageProvider';
import FakeHashProvider from '../providers/HashProvider/fakes/FakeHashProvider';
import FakeUsersRepository from '../repositories/fakes/FakeUsersRepository';
import DeleteAccountService from './DeleteAccountService';

const password = '123456';
const ip = '203.0.113.1';
const invalidSession = { message: 'Invalid JWT token', statusCode: 401 };
const wrongPassword = { message: 'Old password does not match', statusCode: 400 };

const at = (hour: number, day = 10) => new Date(2020, 4, day, hour);
const now = at(12);

describe('DeleteAccount', () => {
    let users: FakeUsersRepository;
    let appointments: FakeAppointmentsRepository;
    let notifications: FakeNotificationRepository;
    let hashProvider: FakeHashProvider;
    let storage: FakeStorageProvider;
    let cache: FakeCacheProvider;
    let deleteAccount: DeleteAccountService;
    let log: jest.SpyInstance;
    let id: string;
    let otherId: string;

    const remove = (userId = id, typed = password) => deleteAccount.execute({ userId, password: typed, ip });
    const book = (userId: string, providerId: string, date: Date) => appointments.create({ userId, providerId, date });
    const stored = async (appointmentId: string) => {
        const { canceledAt, canceledByProvider, slotReleased } = (await appointments.findById(appointmentId))!;
        return [canceledAt, canceledByProvider, slotReleased];
    };
    const noticesOf = async (userId: string) =>
        (await notifications.findUnreadFromRecipient(userId, 50)).map(({ content, author_id }) => [content, author_id]);

    beforeEach(async () => {
        users = new FakeUsersRepository();
        appointments = new FakeAppointmentsRepository(users);
        notifications = new FakeNotificationRepository(users);
        hashProvider = new FakeHashProvider();
        storage = new FakeStorageProvider();
        cache = new FakeCacheProvider();
        deleteAccount = new DeleteAccountService(
            users,
            appointments,
            notifications,
            hashProvider,
            storage,
            cache,
            new FakeAttemptLimiterProvider(),
        );
        log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        jest.spyOn(Date, 'now').mockReturnValue(now.getTime());
        const create = async (name: string) => {
            const user = await users.create({ name, email: `${name}@example.com`, password });
            await users.promoteToProvider(user.id);
            return user.id;
        };
        [id, otherId] = [await create('Ana'), await create('Bia')];
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('should cancel as the client, even within the deadline, and tell the provider without the name', async () => {
        const [started, next, later] = [
            await book(id, otherId, at(12)), await book(id, otherId, at(13)), await book(id, otherId, at(9, 11)),
        ];

        await remove();

        expect(await stored(started.id)).toEqual([null, false, false]);
        for (const appointment of [next, later]) {
            expect(await stored(appointment.id)).toEqual([now, false, false]);
        }
        expect((await noticesOf(otherId)).sort()).toEqual([
            ['Agendamento de 10/05/2020 às 13:00 cancelado por: Um cliente', null],
            ['Agendamento de 11/05/2020 às 09:00 cancelado por: Um cliente', null],
        ]);
        // O horário volta a aceitar agendamento.
        const other = await users.create({ name: 'Caio', email: 'caio@example.com', password });
        await expect(book(other.id, otherId, at(13))).resolves.toHaveProperty('id');
    });

    it('should cancel as the provider, release the time and tell the client without the name', async () => {
        const [started, next] = [await book(otherId, id, at(11)), await book(otherId, id, at(13))];

        await remove();

        expect(await stored(started.id)).toEqual([null, false, false]);
        expect(await stored(next.id)).toEqual([now, true, true]);
        expect(await noticesOf(otherId)).toEqual([
            ['Seu horário de 10/05/2020 às 13:00 foi cancelado pelo cabeleireiro', null],
        ]);
    });

    it('should free the email for a new account, with another id and as a client', async () => {
        await remove();

        expect(await users.findById(id)).toBeUndefined();
        expect(await users.findAllProviders()).toMatchObject([{ id: otherId }]);
        const again = await users.create({ name: 'Ana', email: 'Ana@example.com', password });
        expect(again).toMatchObject({ isProvider: false });
        expect(again.id).not.toBe(id);
    });

    it('should delete the photo and clear every cached list, and only then notify', async () => {
        await users.update(id, { avatar: 'avatar.jpg' });
        await book(id, otherId, at(13));
        const agendaKey = providerAppointmentsCacheKey(otherId, { year: 2019, month: 1, day: 5 });
        await cache.save(`providers-list:v2:${otherId}`, []);
        await cache.save(agendaKey, []);
        const deleteFile = jest.spyOn(storage, 'deleteFile');
        const invalidate = jest.spyOn(cache, 'invalidatePrefix');
        const notify = jest.spyOn(notifications, 'createMany');

        await remove();

        expect(deleteFile.mock.calls).toEqual([['avatar.jpg']]);
        expect(await cache.recover(`providers-list:v2:${otherId}`)).toBeNull();
        expect(await cache.recover(agendaKey)).toBeNull();
        expect(invalidate.mock.invocationCallOrder[1]).toBeLessThan(notify.mock.invocationCallOrder[0]);
    });

    it('should notify everyone at once, except who also deleted the account', async () => {
        const [gone, other] = await Promise.all(
            ['Caio', 'Davi'].map(name => users.create({ name, email: `${name}@example.com`, password })),
        );
        await book(gone.id, id, at(13));
        await book(other.id, id, at(14));
        await book(id, otherId, at(15));
        users.deleteUser(gone.id);
        const createMany = jest.spyOn(notifications, 'createMany');

        await remove();

        expect(createMany).toHaveBeenCalledTimes(1);
        expect(await noticesOf(gone.id)).toEqual([]);
        expect(await noticesOf(other.id)).toEqual([
            ['Seu horário de 10/05/2020 às 14:00 foi cancelado pelo cabeleireiro', null],
        ]);
        expect(await noticesOf(otherId)).toHaveLength(1);
    });

    it('should succeed when the notifications fail, logging only the error code', async () => {
        await book(id, otherId, at(13));
        const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        jest.spyOn(notifications, 'createMany').mockRejectedValueOnce(
            Object.assign(new Error('Um cliente'), { name: 'QueryFailedError', code: '57P01' }),
        );

        await expect(remove()).resolves.toBeUndefined();

        expect(error.mock.calls).toEqual([
            ['Failed to notify about the appointments canceled by the account deletion:', 'QueryFailedError', '57P01'],
        ]);
    });

    it('should succeed and log only the file when deleting the photo fails, and only the id and the date of the deletion', async () => {
        await users.update(id, { avatar: 'avatar.jpg' });
        const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        jest.spyOn(storage, 'deleteFile').mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'EBUSY' }));

        await expect(remove()).resolves.toBeUndefined();

        expect(error.mock.calls).toEqual([['Failed to delete the avatar file:', 'avatar.jpg', 'EBUSY']]);
        expect(log.mock.calls).toEqual([[`Account deleted: ${id} ${now.toISOString()}`]]);
    });

    it('should keep everything with a wrong password and block after 5, even with the right one', async () => {
        const { id: appointmentId } = await book(id, otherId, at(13));

        for (let attempt = 0; attempt < 5; attempt += 1) {
            await expect(remove(id, 'wrong')).rejects.toMatchObject(wrongPassword);
        }
        await expect(remove()).rejects.toMatchObject({ message: 'Too many attempts', statusCode: 429 });

        expect(await users.findById(id)).toMatchObject({ name: 'Ana' });
        expect(await stored(appointmentId)).toEqual([null, false, false]);
        expect(await noticesOf(otherId)).toEqual([]);
        expect(log).not.toHaveBeenCalled();
    });

    it('should refuse when the password changes after the check', async () => {
        jest.spyOn(hashProvider, 'compareHash').mockImplementationOnce(async () => {
            await users.update(id, { password: 'another' });
            return true;
        });

        await expect(remove()).rejects.toMatchObject(wrongPassword);

        expect(await users.findById(id)).toMatchObject({ name: 'Ana', password: 'another' });
    });

    it('should delete and notify once when two requests race, and refuse the other as an invalid session', async () => {
        await book(id, otherId, at(13));

        const results = await Promise.allSettled([remove(), remove()]);

        expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
        expect(results.find(({ status }) => status === 'rejected')).toMatchObject({ reason: invalidSession });
        expect(await noticesOf(otherId)).toHaveLength(1);
        await expect(remove()).rejects.toMatchObject(invalidSession);
    });
});
