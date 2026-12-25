import { Equal, In, IsNull, MoreThan, MoreThanOrEqual, QueryFailedError } from 'typeorm';

import AppDataSource from '@shared/infra/typeorm/data-source';
import AppError from '@shared/error/AppError';
import User from '@modules/users/infra/typeorm/entities/User';
import UserToken from '@modules/users/infra/typeorm/entities/UserToken';
import Notification from '@modules/notifications/infra/typeorm/entities/Notification';
import Appointment from '../entities/Appointment';
import ClosedDay from '../entities/ClosedDay';
import AppointmentsRepository from './AppointmentsRepository';

jest.mock('@shared/infra/typeorm/data-source', () => ({
    __esModule: true,
    default: { getRepository: jest.fn() },
}));

// O construtor de consultas devolve ele mesmo a cada passo, até o execute ou o getRawMany.
const queryBuilder = {
    execute: jest.fn(),
    getRawMany: jest.fn(),
    ...Object.fromEntries(
        ['insert', 'into', 'values', 'orIgnore', 'select', 'where', 'andWhere', 'orderBy'].map(
            step => [step, jest.fn().mockReturnThis()],
        ),
    ),
} as Record<string, jest.Mock>;

const manager = {
    query: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    countBy: jest.fn(),
    update: jest.fn(),
    existsBy: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(() => queryBuilder),
    transaction: jest.fn(),
};

const ormRepository = {
    manager,
    create: jest.fn(data => ({ ...data })),
    findOne: jest.fn(),
    find: jest.fn(),
    countBy: jest.fn(),
    update: jest.fn(),
};

const data = {
    providerId: 'provider',
    userId: 'user',
    date: new Date(2020, 4, 10, 13),
};

function databaseError(code: string, constraint: string): QueryFailedError {
    return new QueryFailedError(
        'INSERT INTO "appointments"',
        [],
        Object.assign(new Error('database error'), { code, constraint }),
    );
}

describe('AppointmentsRepository', () => {
    let appointmentsRepository: AppointmentsRepository;

    beforeEach(() => {
        (AppDataSource.getRepository as jest.Mock).mockReturnValue(ormRepository);
        manager.transaction.mockImplementation((_, run) => run(manager));
        manager.findOne.mockResolvedValue({ id: 'provider' });
        manager.find.mockResolvedValue([{ id: 'provider', isProvider: true }, { id: 'user', isProvider: false }]);
        appointmentsRepository = new AppointmentsRepository();
    });

    const LOCK = ['SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['closed-day:provider:2020-05-10']];
    const order = (...mocks: jest.Mock[]) => mocks.map(mock => mock.mock.invocationCallOrder[0]);

    const activeUsers = (...ids: string[]) => [
        User,
        {
            select: { id: true, isProvider: true },
            where: { id: In(ids) },
            order: { id: 'ASC' },
            lock: { mode: 'pessimistic_read' },
        },
    ];

    it('should lock the day, both users, check that it is open and only then save, in the same transaction', async () => {
        const appointment = await appointmentsRepository.create(data);

        expect(appointment).toMatchObject(data);
        expect(manager.transaction).toHaveBeenCalledWith('READ COMMITTED', expect.any(Function));
        expect(manager.query.mock.calls).toEqual([LOCK]);
        expect(manager.existsBy.mock.calls).toEqual([[ClosedDay, { providerId: 'provider', day: '2020-05-10' }]]);
        expect(manager.save.mock.calls).toEqual([[appointment]]);
        expect(manager.find.mock.calls).toEqual([activeUsers('provider', 'user')]);
        const steps = order(manager.query, manager.find, manager.existsBy, manager.save);
        expect(steps).toEqual([...steps].sort((a, b) => a - b));
    });

    it.each([
        ['who is not a provider', [{ id: 'provider', isProvider: false }, { id: 'user' }], 'Provider not found', 400],
        ['a deleted provider', [{ id: 'user', isProvider: true }], 'Provider not found', 400],
        ['a deleted client', [{ id: 'provider', isProvider: true }], 'Invalid JWT token', 401],
        ['both deleted', [], 'Invalid JWT token', 401],
    ])('should refuse %s, without saving', async (_, users, message, statusCode) => {
        manager.find.mockResolvedValueOnce(users);

        await expect(appointmentsRepository.create(data)).rejects.toMatchObject({ message, statusCode });
        expect(manager.save).not.toHaveBeenCalled();
    });

    describe('deleteUser', () => {
        const now = new Date(2020, 4, 10, 12);
        const active = { date: MoreThan(now), canceledAt: IsNull() };
        const at = (hour: number) => ({ id: String(hour), userId: 'user', providerId: 'provider', date: new Date(2020, 4, 10, hour) });

        it('should lock the account with the checked password and then clean everything, locking in order', async () => {
            manager.findOne.mockResolvedValueOnce({ id: 'user', avatar: 'avatar.jpg' });
            manager.find.mockResolvedValueOnce([]).mockResolvedValueOnce([at(15), at(13)]);

            await expect(appointmentsRepository.deleteUser('user', 'hash', now)).resolves.toEqual({
                avatar: 'avatar.jpg',
                canceled: [at(13), at(15)],
            });

            expect(manager.transaction).toHaveBeenCalledWith('READ COMMITTED', expect.any(Function));
            // Quem segura o lock do dia pode estar esperando a linha do usuário.
            expect(manager.query).not.toHaveBeenCalled();
            expect(manager.findOne.mock.calls).toEqual([
                [User, {
                    select: { id: true, avatar: true },
                    where: { id: 'user', password: Equal('hash') },
                    lock: { mode: 'pessimistic_write' },
                }],
            ]);
            const inOrder = { order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' } };
            const asClient = { userId: 'user', ...active };
            const asProvider = { providerId: 'user', ...active };
            expect(manager.find.mock.calls).toEqual([
                [Notification, { where: [{ author_id: 'user' }, { recipient_id: 'user' }], ...inOrder }],
                [Appointment, { where: [asClient, asProvider], ...inOrder }],
            ]);
            expect(manager.delete.mock.calls).toEqual([
                [UserToken, { userId: 'user' }],
                [ClosedDay, { providerId: 'user' }],
                [Notification, { author_id: 'user' }],
                [Notification, { recipient_id: 'user' }],
            ]);
            expect(manager.update.mock.calls).toEqual([
                [Appointment, asClient, { canceledAt: now }],
                [Appointment, asProvider, { canceledAt: now, canceledByProvider: true, slotReleased: true }],
                [User, { id: 'user' }, {
                    name: expect.any(Function),
                    email: expect.any(Function),
                    password: expect.any(Function),
                    avatar: expect.any(Function),
                    isProvider: false,
                    deletedAt: now,
                }],
            ]);
            const { name, email, password, avatar } = manager.update.mock.calls[2][2];
            expect([name(), email(), password(), avatar()]).toEqual(Array(4).fill('NULL'));
            const steps = [
                manager.findOne.mock.invocationCallOrder[0],
                manager.delete.mock.invocationCallOrder[0],
                manager.find.mock.invocationCallOrder[0],
                manager.delete.mock.invocationCallOrder[2],
                manager.find.mock.invocationCallOrder[1],
                manager.update.mock.invocationCallOrder[0],
            ];
            expect(steps).toEqual([...steps].sort((a, b) => a - b));
        });

        it('should change nothing when the account is gone or the password is another', async () => {
            manager.findOne.mockResolvedValueOnce(null);

            await expect(appointmentsRepository.deleteUser('user', 'hash', now)).resolves.toBeUndefined();

            [manager.find, manager.delete, manager.update].forEach(mock => expect(mock).not.toHaveBeenCalled());
        });

        it('should count the next active appointments of each side', async () => {
            ormRepository.countBy.mockResolvedValueOnce(2).mockResolvedValueOnce(3);

            await expect(appointmentsRepository.countActiveAfter('user', now)).resolves.toEqual({ asClient: 2, asProvider: 3 });

            expect(ormRepository.countBy.mock.calls).toEqual([
                [{ userId: 'user', ...active }],
                [{ providerId: 'user', ...active }],
            ]);
        });
    });

    it('should not remove a provider who deleted the account', async () => {
        manager.findOne.mockResolvedValueOnce(null);

        await expect(appointmentsRepository.removeProvider('provider', new Date())).resolves.toBeUndefined();

        expect(manager.update).not.toHaveBeenCalled();
    });

    it('should not close a day of a deleted account', async () => {
        manager.find.mockResolvedValueOnce([]);

        await expect(appointmentsRepository.closeDay('provider', '2020-05-10', new Date())).rejects.toMatchObject({
            message: 'Invalid JWT token',
            statusCode: 401,
        });
        expect(queryBuilder.insert).not.toHaveBeenCalled();
    });

    it.each([
        [0, [[User, { id: 'provider' }, { isProvider: false }]]],
        [2, []],
    ])('should lock the provider and only then count %i next active appointments to remove', async (active, updates) => {
        const now = new Date(2020, 4, 10, 12);
        manager.countBy.mockResolvedValueOnce(active);

        await expect(appointmentsRepository.removeProvider('provider', now)).resolves.toBe(active);

        expect(manager.transaction).toHaveBeenCalledWith('READ COMMITTED', expect.any(Function));
        expect(manager.findOne.mock.calls).toEqual([
            [User, { select: { id: true }, where: { id: 'provider' }, lock: { mode: 'for_no_key_update' } }],
        ]);
        expect(manager.countBy.mock.calls).toEqual([
            [Appointment, { providerId: 'provider', date: MoreThan(now), canceledAt: IsNull() }],
        ]);
        expect(manager.update.mock.calls).toEqual(updates);
        const [locked, counted] = order(manager.findOne, manager.countBy);
        expect(locked).toBeLessThan(counted);
    });

    it('should lock and check the day in the business time zone', async () => {
        // 23h de 10/05 em São Paulo, já dia 11 em UTC.
        await appointmentsRepository.create({ ...data, date: new Date('2020-05-11T02:00:00.000Z') });

        expect(manager.query.mock.calls).toEqual([LOCK]);
        expect(manager.existsBy).toHaveBeenCalledWith(ClosedDay, { providerId: 'provider', day: '2020-05-10' });
    });

    it('should refuse a closed day as an already booked time, without saving', async () => {
        manager.existsBy.mockResolvedValueOnce(true);

        await expect(appointmentsRepository.create(data)).rejects.toMatchObject({
            message: 'This appointment is already booked',
            statusCode: 400,
        });
        expect(manager.save).not.toHaveBeenCalled();
    });

    it('should lock the day and the provider, close it and cancel, locked in order, the next active appointments', async () => {
        const now = new Date(2020, 4, 10, 12);
        const at = (hour: number) => new Date(2020, 4, 10, hour);
        manager.find.mockResolvedValueOnce([{ id: 'provider' }]).mockResolvedValueOnce([
            { id: '1', userId: 'user', date: at(15) },
            { id: '2', userId: null, date: at(13) },
        ]);

        const canceled = await appointmentsRepository.closeDay('provider', '2020-05-10', now);

        expect(canceled).toEqual([
            { userId: null, date: at(13) },
            { userId: 'user', date: at(15) },
        ]);
        expect(manager.transaction).toHaveBeenCalledWith('READ COMMITTED', expect.any(Function));
        expect(manager.query.mock.calls).toEqual([LOCK]);
        expect(queryBuilder.into).toHaveBeenCalledWith(ClosedDay);
        expect(queryBuilder.values).toHaveBeenCalledWith({ providerId: 'provider', day: '2020-05-10' });
        expect(queryBuilder.orIgnore).toHaveBeenCalled();
        const [users, appointments] = manager.find.mock.calls;
        expect(users).toEqual(activeUsers('provider'));
        const [, { where }] = appointments;
        expect(appointments).toEqual([Appointment, { where, order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' } }]);
        expect(where).toEqual({ providerId: 'provider', canceledAt: IsNull(), date: expect.anything() });
        const [after, sameDay] = where.date.value;
        expect(after).toEqual(MoreThan(now));
        expect(sameDay.getSql('"date"')).toContain('to_char("date"');
        expect(sameDay.objectLiteralParameters).toEqual({ day: '2020-05-10' });
        expect(manager.update.mock.calls).toEqual([
            [Appointment, where, { canceledAt: now, canceledByProvider: true, slotReleased: true }],
        ]);
        const steps = [
            ...order(manager.query, manager.find, queryBuilder.insert),
            manager.find.mock.invocationCallOrder[1],
            ...order(manager.update),
        ];
        expect(steps).toEqual([...steps].sort((a, b) => a - b));
    });

    it('should let the transaction undo the closing when canceling fails', async () => {
        const failure = databaseError('57014', '');
        manager.update.mockRejectedValueOnce(failure);

        await expect(appointmentsRepository.closeDay('provider', '2020-05-10', new Date())).rejects.toBe(failure);
        // Quem desfaz é a transação: a falha precisa sair de dentro dela.
        await expect(manager.transaction.mock.results[0].value).rejects.toBe(failure);
    });

    it('should reopen, check and list the closed days as text', async () => {
        const closedDay = { providerId: 'provider', day: '2020-05-10' };
        manager.existsBy.mockResolvedValueOnce(true);
        queryBuilder.getRawMany.mockResolvedValueOnce([{ day: '2020-05-10' }, { day: '2020-05-12' }]);

        await appointmentsRepository.reopenDay('provider', '2020-05-10');
        expect(await appointmentsRepository.isDayClosed('provider', '2020-05-10')).toBe(true);
        expect(await appointmentsRepository.findClosedDaysInMonth({ providerId: 'provider', year: 2020, month: 5 })).toEqual([
            '2020-05-10',
            '2020-05-12',
        ]);

        expect(manager.delete.mock.calls).toEqual([[ClosedDay, closedDay]]);
        expect(manager.existsBy.mock.calls).toEqual([[ClosedDay, closedDay]]);
        expect(queryBuilder.select).toHaveBeenCalledWith(expect.stringContaining('to_char'), 'day');
        expect(queryBuilder.orderBy).toHaveBeenCalledWith('closed.day');
    });

    it.each([
        [2020, 5, '2020-05-01', '2020-06-01'],
        [2020, 12, '2020-12-01', '2021-01-01'],
        [9999, 12, '9999-12-01', '10000-01-01'],
    ])('should search the closed days of %i/%i by a range', async (year, month, start, end) => {
        queryBuilder.getRawMany.mockResolvedValueOnce([]);

        await appointmentsRepository.findClosedDaysInMonth({ providerId: 'provider', year, month });

        expect(queryBuilder.where).toHaveBeenCalledWith({ providerId: 'provider' });
        expect(queryBuilder.andWhere.mock.calls).toEqual([
            ['closed.day >= :start AND closed.day < :end', { start, end }],
        ]);
    });

    it('should release only the time canceled by the provider', async () => {
        await appointmentsRepository.release('id', 'provider');

        expect(ormRepository.update.mock.calls).toEqual([
            [{ id: 'id', providerId: 'provider', canceledByProvider: true, slotReleased: false }, { slotReleased: true }],
        ]);
    });

    it('should translate the provider and date unique violation into an already booked error', async () => {
        manager.save.mockRejectedValueOnce(
            databaseError('23505', 'UniqueAppointmentProviderDate'),
        );

        const promise = appointmentsRepository.create(data);

        await expect(promise).rejects.toBeInstanceOf(AppError);
        await expect(promise).rejects.toMatchObject({
            message: 'This appointment is already booked',
            statusCode: 400,
        });
    });

    it('should translate the user and date unique violation into a user already booked error', async () => {
        manager.save.mockRejectedValueOnce(
            databaseError('23505', 'UniqueAppointmentUserDate'),
        );

        const promise = appointmentsRepository.create(data);

        await expect(promise).rejects.toBeInstanceOf(AppError);
        await expect(promise).rejects.toMatchObject({
            message: 'You already have an appointment at this time',
            statusCode: 400,
        });
    });

    it('should find the appointment of the user on the date', async () => {
        const { date, userId } = data;
        ormRepository.findOne.mockResolvedValueOnce(data).mockResolvedValueOnce(null);

        expect(await appointmentsRepository.findByDateFromUser(date, userId)).toBe(data);
        expect(await appointmentsRepository.findByDateFromUser(date, userId)).toBeUndefined();
        expect(ormRepository.findOne).toHaveBeenCalledWith({ where: { date, userId, canceledAt: IsNull() } });
    });

    it('should ignore canceled appointments, except by id, in the agenda and those that still occupy the time of the provider', async () => {
        const { date, providerId, userId } = data;
        const month = { providerId, year: 2020, month: 5 };
        const day = { ...month, day: 10 };

        await appointmentsRepository.findByDate(date, providerId);
        await appointmentsRepository.findById('id');
        await appointmentsRepository.findAllFromUserAfter(userId, date);
        await appointmentsRepository.findAllInMonthFromProvider(month);
        await appointmentsRepository.findAllInDayFromProvider(day);
        await appointmentsRepository.findAllInDayFromProvider({ ...day, includeCanceled: true });

        expect(ormRepository.findOne.mock.calls.map(([{ where }]) => where)).toEqual([
            [
                { date, providerId, canceledAt: IsNull() },
                { date, providerId, canceledByProvider: true, slotReleased: false },
            ],
            { id: 'id' },
        ]);
        const [fromUser, inMonth, inDay, agenda] = ormRepository.find.mock.calls.map(([options]) => options);
        expect(fromUser).toEqual({
            where: [{ userId, date: MoreThan(date), canceledAt: IsNull() }],
            relations: ['provider'],
            order: { date: 'ASC', canceledAt: { direction: 'DESC', nulls: 'FIRST' } },
        });
        for (const { where } of [inMonth, inDay]) {
            expect(where).toEqual([
                { providerId, date: expect.anything(), canceledAt: IsNull() },
                { providerId, date: expect.anything(), canceledByProvider: true, slotReleased: false },
            ]);
        }
        expect(agenda.where).toEqual([{ providerId, date: expect.anything() }]);
        expect(agenda.order).toEqual({ date: 'ASC', canceledAt: { direction: 'DESC', nulls: 'FIRST' } });
    });

    it('should include the appointments canceled by the provider since the given instant', async () => {
        const { date, userId } = data;
        const startOfDay = new Date(2020, 4, 10);

        await appointmentsRepository.findAllFromUserAfter(userId, date, startOfDay);

        expect(ormRepository.find.mock.calls[0][0].where).toEqual([
            { userId, date: MoreThan(date), canceledAt: IsNull() },
            { userId, date: MoreThanOrEqual(startOfDay), canceledByProvider: true },
        ]);
    });

    it.each([
        [1, true],
        [0, false],
    ])('should cancel by the provider only while active: %i changed answers %s', async (affected, canceled) => {
        const canceledAt = new Date();
        ormRepository.update.mockResolvedValueOnce({ affected });

        expect(await appointmentsRepository.cancelByProvider('id', 'provider', canceledAt)).toBe(canceled);
        expect(ormRepository.update).toHaveBeenCalledWith(
            { id: 'id', providerId: 'provider', canceledAt: IsNull() },
            { canceledAt, canceledByProvider: true },
        );
    });

    it.each([
        [1, true],
        [0, false],
    ])('should cancel only while active: %i changed answers %s', async (affected, canceled) => {
        const canceledAt = new Date();
        ormRepository.update.mockResolvedValueOnce({ affected });

        expect(await appointmentsRepository.cancel('id', 'user', canceledAt)).toBe(canceled);
        expect(ormRepository.update).toHaveBeenCalledWith({ id: 'id', userId: 'user', canceledAt: IsNull() }, { canceledAt });
    });

    it.each([
        ['a unique violation of another constraint', databaseError('23505', 'AnotherConstraint')],
        ['another database error', databaseError('23503', 'AppointmentProvider')],
        ['another code on the same constraint', databaseError('40001', 'UniqueAppointmentProviderDate')],
        ['another code on the user constraint', databaseError('40001', 'UniqueAppointmentUserDate')],
        ['a non database error', new Error('connection lost')],
    ])('should rethrow %s unchanged', async (_, failure) => {
        manager.save.mockRejectedValueOnce(failure);

        await expect(appointmentsRepository.create(data)).rejects.toBe(failure);
    });
});
