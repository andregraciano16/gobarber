import FakeAppointmentsRepository from '../repositories/fakes/FakeAppointmentsRepository';
import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import CreateAppointmentService from './CreateAppointmentService';
import AppError from '@shared/error/AppError';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';

let fakeAppointmentRepository: FakeAppointmentsRepository;
let fakeNotificationRepository: FakeNotificationRepository;
let createAppointment: CreateAppointmentService;
let fakeCacheProvider: FakeCacheProvider;

describe('CreateAppointment', () => {

    beforeEach(() => {
        fakeAppointmentRepository = new FakeAppointmentsRepository();
        fakeNotificationRepository = new FakeNotificationRepository();
        fakeCacheProvider = new FakeCacheProvider();
        createAppointment = new CreateAppointmentService(
            fakeAppointmentRepository,
            fakeNotificationRepository,
            fakeCacheProvider,
        );
    });

    it('should be able to create new appointment', async () => {
        
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });
        
        const appointment = await createAppointment.execute({
            date: new Date(2020, 4, 10, 13),
            userId: 'user',
            providerId: '12345678945'
        });

        expect(appointment).toHaveProperty('id');
        expect(appointment.providerId).toBe('12345678945');

        const persisted = await fakeAppointmentRepository.findByDate(
            new Date(2020, 4, 10, 13),
            '12345678945',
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
            providerId: '12345678945'
        });

        expect(createNotification).toHaveBeenCalledWith({
            recipient_id: '12345678945',
            content: 'Novo agendamento para dia 10/05/2020 às 13:00h',
        });
        const notification = await createNotification.mock.results[0].value;
        expect(notification.id).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
        );
        expect(notification.read).toBe(false);
    });

    it('should be able to create two appointments on the same time', async () => {
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });

        const appointmentDate = new Date(2020, 4, 10, 13);
        await createAppointment.execute({
            date: appointmentDate,
            userId: 'user',
            providerId: '12345678945'
        });

        await expect(
            createAppointment.execute({
                date: appointmentDate,
                userId: 'user',
                providerId: '12345678945'
            }),
        ).rejects.toBeInstanceOf(AppError);

    });

    it('should not be able to create an appointment on a past date', async () => {
       jest.spyOn(Date, 'now').mockImplementationOnce(() => {
           return new Date(2020, 4, 10, 12).getTime();
       });

        await expect(
            createAppointment.execute({
                date: new Date(2020, 4, 10 , 11),
                userId: 'user',
                providerId: '12345678945'
            }),
        ).rejects.toBeInstanceOf(AppError);

    });
    
    it('should not be able to create an appointment with same user as provider', async () => {
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });
 
         await expect(
             createAppointment.execute({
                 date: new Date(2020, 4, 10 , 13),
                 userId: '12345678945',
                 providerId: '12345678945'
             }),
         ).rejects.toBeInstanceOf(AppError);
 
     });

     it('should not be able to create an appointment before 8am and after 5pm', async () => {
        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            return new Date(2020, 4, 10, 12).getTime();
        });
 
         await expect(
             createAppointment.execute({
                 date: new Date(2020, 4, 11 , 7),
                 userId: 'user-id',
                 providerId: 'provider-id'
             }),
         ).rejects.toBeInstanceOf(AppError);

         await expect(
            createAppointment.execute({
                date: new Date(2020, 4, 11 , 18),
                userId: 'user-id',
                providerId: 'provider-id'
            }),
        ).rejects.toBeInstanceOf(AppError);
 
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
                providerId: '12345678945',
            }),
        ).rejects.toBe(failure);

        expect(createNotification).not.toHaveBeenCalled();
        expect(invalidate).not.toHaveBeenCalled();
    });

})
