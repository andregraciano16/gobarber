import { startOfHour, isBefore, isValid, getHours, format, getYear, getMonth, getDate } from 'date-fns';
import { injectable, inject } from 'tsyringe';

import AppError from '../../../shared/error/AppError';
import AppointmentAlreadyBookedError from '../errors/AppointmentAlreadyBookedError';
import ProviderNotFoundError from '../errors/ProviderNotFoundError';
import UserAlreadyBookedError from '../errors/UserAlreadyBookedError';
import Appointment from '../infra/typeorm/entities/Appointment';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import IAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';
import { bookingByUser } from '../utils/attempts';
import notifyAppointment, { UNKNOWN_CLIENT } from '../utils/notifyAppointment';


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

        @inject('AttemptLimiterProvider')
        private attemptLimiter: IAttemptLimiterProvider,
    ) { }

    public async execute({ date, providerId, userId }: IRequest): Promise<Appointment> {
        const appointmentDate = startOfHour(date);

        if (userId === providerId) {
            throw new AppError("You can't create appointment with yourself");
        }

        // Inválida: a primeira hora que o Date aceita, no ano -271821, fica fora do limite ao arredondar.
        if (!isValid(appointmentDate) || isBefore(appointmentDate, Date.now())) {
           throw new AppError("You cant't create an appointment on a past date. ");
        }   

        if (getHours(appointmentDate) < 8 || getHours(appointmentDate) > 17) {
           throw new AppError("You can't create an appointments between 8am and 5pm");
        }

        // Antes do horário: de quem não é barbeiro, a resposta não diz se há algo marcado.
        const provider = await this.userRepository.findById(providerId);

        if (!provider?.isProvider) {
            throw new ProviderNotFoundError();
        }

        // Depois do passado: o Postgres não aceita datas muito antigas.
        const findAppointmentInSameDate = await this.appointmentsRepository.findByDate(
            appointmentDate,
            providerId,
        );

        // Dia fechado: a mesma resposta do horário ocupado, que o app já trata.
        if (
            findAppointmentInSameDate ||
            (await this.appointmentsRepository.isDayClosed(providerId, format(appointmentDate, 'yyyy-MM-dd')))
        ) {
            throw new AppointmentAlreadyBookedError();
        }

        const userAppointmentInSameDate = await this.appointmentsRepository.findByDateFromUser(
            appointmentDate,
            userId,
        );

        if (userAppointmentInSameDate) {
            throw new UserAlreadyBookedError();
        }

        // Só aqui, para o pedido recusado acima não contar.
        await this.attemptLimiter.hit(bookingByUser(userId));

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

        await notifyAppointment({
            userRepository: this.userRepository,
            notificationRepository: this.notificationRepository,
            recipientId: providerId,
            authorId: userId,
            // O nome fica no fim: no começo, permitiria forjar a frase do aviso.
            content: name => `Novo agendamento para ${format(appointmentDate, "dd/MM/yyyy 'às' HH:mm")}: ${name || UNKNOWN_CLIENT}`,
            // A exclusão da conta cancela o agendamento e avisa: este chegaria depois, como se ele valesse.
            requiresAuthor: true,
            failureMessage: 'Failed to notify the provider about the new appointment:',
        });

        return appointment;
    }
}

export default CreateAppointmentService;
