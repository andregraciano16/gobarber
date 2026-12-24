import { startOfHour, isBefore, getHours, format, getYear, getMonth, getDate } from 'date-fns';
import { injectable, inject } from 'tsyringe';

import AppError from '../../../shared/error/AppError';
import AppointmentAlreadyBookedError from '../errors/AppointmentAlreadyBookedError';
import UserAlreadyBookedError from '../errors/UserAlreadyBookedError';
import Appointment from '../infra/typeorm/entities/Appointment';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';
import IUserRepository from '@modules/users/repositories/IUserRepository';


interface IRequest {
    providerId: string;
    userId: string;
    date: Date;
}

@injectable()
class CreateAppointmentService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,

        @inject('NotificationRepository')
        private notificationRepository: INotificationRepository,

        @inject('CacheProvider')
        private cacheProvider: ICacheProvider,

        @inject('UserRepository')
        private userRepository: IUserRepository,
    ) { }

    public async execute({ date, providerId, userId }: IRequest): Promise<Appointment> {
        const appointmentDate = startOfHour(date);
        
        const findAppointmentInSameDate = await this.appointmentsRepository.findByDate(
            appointmentDate,
            providerId,
        );

        if (userId === providerId) {
            throw new AppError("You can't create appointment with yourself");
        }

        if (isBefore(appointmentDate, Date.now())) {
           throw new AppError("You cant't create an appointment on a past date. ");
        }   

        if (getHours(appointmentDate) < 8 || getHours(appointmentDate) > 17) {
           throw new AppError("You can't create an appointments between 8am and 5pm");
        }

        if (findAppointmentInSameDate) {
            throw new AppointmentAlreadyBookedError();
        }

        const provider = await this.userRepository.findById(providerId);

        if (!provider) {
            throw new AppError('Provider not found');
        }

        const userAppointmentInSameDate = await this.appointmentsRepository.findByDateFromUser(
            appointmentDate,
            userId,
        );

        if (userAppointmentInSameDate) {
            throw new UserAlreadyBookedError();
        }

        const appointment = await this.appointmentsRepository.create({
            providerId,
            userId,
            date: appointmentDate,
        });

        // Antes da notificação: se ela falhar, a agenda em cache não fica antiga.
        await this.cacheProvider.invalidate(
            providerAppointmentsCacheKey(providerId, {
                year: getYear(appointmentDate),
                month: getMonth(appointmentDate) + 1,
                day: getDate(appointmentDate),
            }),
        );

        const dateFormatted = format(appointmentDate, "dd/MM/yyyy 'às' HH:mm'h'");

        await this.notificationRepository.create({
            recipient_id: providerId,
            content: `Novo agendamento para dia ${dateFormatted}` 
        });

        return appointment;
    }
}

export default CreateAppointmentService;
