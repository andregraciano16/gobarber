import { IsNull, MoreThan, MoreThanOrEqual, QueryFailedError } from 'typeorm';

import AppDataSource from '@shared/infra/typeorm/data-source';
import AppError from '@shared/error/AppError';
import AppointmentsRepository from './AppointmentsRepository';

jest.mock('@shared/infra/typeorm/data-source', () => ({
    __esModule: true,
    default: { getRepository: jest.fn() },
}));

const ormRepository = {
    create: jest.fn(data => ({ ...data })),
    save: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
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
        appointmentsRepository = new AppointmentsRepository();
    });

    it('should save and return the appointment', async () => {
        const appointment = await appointmentsRepository.create(data);

        expect(appointment).toMatchObject(data);
        expect(ormRepository.save).toHaveBeenCalledWith(appointment);
    });

    it('should translate the provider and date unique violation into an already booked error', async () => {
        ormRepository.save.mockRejectedValueOnce(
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
        ormRepository.save.mockRejectedValueOnce(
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
                { date, providerId, canceledByProvider: true },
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
                { providerId, date: expect.anything(), canceledByProvider: true },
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
        ormRepository.save.mockRejectedValueOnce(failure);

        await expect(appointmentsRepository.create(data)).rejects.toBe(failure);
    });
});
