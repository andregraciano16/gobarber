import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';
import ReleaseAppointmentService from './ReleaseAppointmentService';

const date = new Date(2020, 4, 10, 13);
const canceledAt = new Date(2020, 4, 10, 9);

describe('ReleaseAppointment', () => {
    let appointments: FakeAppointmentsRepository;
    let releaseAppointment: ReleaseAppointmentService;
    let invalidate: jest.SpyInstance;

    const book = (userId = 'client') => appointments.create({ providerId: 'provider', userId, date });
    const bookCanceled = async () => {
        const { id } = await book();
        await appointments.cancelByProvider(id, 'provider', canceledAt);
        return id;
    };
    const release = (appointmentId: string, providerId = 'provider') =>
        releaseAppointment.execute({ appointmentId, providerId });
    const isReleased = async (id: string) => (await appointments.findById(id))?.slotReleased;

    beforeEach(() => {
        appointments = new FakeAppointmentsRepository();
        const cache = new FakeCacheProvider();
        releaseAppointment = new ReleaseAppointmentService(appointments, cache);
        invalidate = jest.spyOn(cache, 'invalidate');
        jest.spyOn(Date, 'now').mockReturnValue(date.getTime() - 1);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it.each(['client', 'other-client'])('should free the time to %s, keeping the appointment canceled', async userId => {
        const id = await bookCanceled();
        await expect(book(userId)).rejects.toMatchObject({ message: 'This appointment is already booked' });

        await release(id);

        expect(await appointments.findById(id)).toMatchObject({ canceledAt, canceledByProvider: true, slotReleased: true });
        expect(invalidate.mock.calls).toEqual([
            [providerAppointmentsCacheKey('provider', { year: 2020, month: 5, day: 10 })],
        ]);
        await expect(book(userId)).resolves.toHaveProperty('id');
    });

    it('should change nothing when already released, even after the scheduled time', async () => {
        const id = await bookCanceled();
        await release(id);
        jest.spyOn(Date, 'now').mockReturnValue(date.getTime());

        await expect(release(id)).resolves.toBeUndefined();

        expect(invalidate).toHaveBeenCalledTimes(1);
    });

    it('should change nothing when the client canceled', async () => {
        const { id } = await book();
        await appointments.cancel(id, 'client', canceledAt);

        await expect(release(id)).resolves.toBeUndefined();

        expect(await isReleased(id)).toBe(false);
        expect(invalidate).not.toHaveBeenCalled();
    });

    it('should refuse an active appointment', async () => {
        const { id } = await book();

        await expect(release(id)).rejects.toMatchObject({
            message: 'Only canceled appointments can be released',
            statusCode: 400,
        });
        expect(await isReleased(id)).toBe(false);
    });

    it('should refuse at the scheduled time', async () => {
        const id = await bookCanceled();
        jest.spyOn(Date, 'now').mockReturnValue(date.getTime());

        await expect(release(id)).rejects.toMatchObject({
            message: 'Appointments can only be released before the scheduled time',
            statusCode: 400,
        });
        expect(await isReleased(id)).toBe(false);
    });

    it('should answer the same to a missing appointment, to the client and to someone else', async () => {
        const id = await bookCanceled();
        const notFound = { message: 'Appointment not found', statusCode: 404 };

        await expect(release('missing')).rejects.toEqual(notFound);
        await expect(release(id, 'client')).rejects.toEqual(notFound);
        await expect(release(id, 'other-provider')).rejects.toEqual(notFound);
        expect(await isReleased(id)).toBe(false);
    });
});
