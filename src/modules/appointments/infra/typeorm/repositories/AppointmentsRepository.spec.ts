import { QueryFailedError } from 'typeorm';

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

    it.each([
        ['a unique violation of another constraint', databaseError('23505', 'AnotherConstraint')],
        ['another database error', databaseError('23503', 'AppointmentProvider')],
        ['another code on the same constraint', databaseError('40001', 'UniqueAppointmentProviderDate')],
        ['a non database error', new Error('connection lost')],
    ])('should rethrow %s unchanged', async (_, failure) => {
        ormRepository.save.mockRejectedValueOnce(failure);

        await expect(appointmentsRepository.create(data)).rejects.toBe(failure);
    });
});
