import { format, getYear, getMonth, getDate } from 'date-fns';
import { injectable, inject } from 'tsyringe';

import AppError from '@shared/error/AppError';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';
import { CANCELLATION_DEADLINE_HOURS, isCancelable } from '../utils/cancellationDeadline';
import notifyProvider from '../utils/notifyProvider';
import IUserRepository from '@modules/users/repositories/IUserRepository';

interface IRequest {
    appointmentId: string;
    userId: string;
}

@injectable()
class CancelAppointmentService {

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

    public async execute({ appointmentId, userId }: IRequest): Promise<void> {
        const appointment = await this.appointmentsRepository.findById(appointmentId);

        // A mesma resposta nos dois casos, para não revelar que o agendamento de outra pessoa existe.
        if (!appointment || appointment.userId !== userId) {
            throw new AppError('Appointment not found', 404);
        }

        // Antes do prazo: repetir o pedido não falha, mesmo que o prazo já tenha passado.
        if (appointment.canceledAt) {
            return;
        }

        const { date, providerId } = appointment;
        const now = Date.now();

        if (!isCancelable(date, now)) {
            throw new AppError(
                `Appointments can only be canceled up to ${CANCELLATION_DEADLINE_HOURS} hours before the scheduled time`,
            );
        }

        const canceled = await this.appointmentsRepository.cancel(appointmentId, userId, new Date(now));

        // Outra requisição cancelou depois da consulta e já avisa o prestador; ou o prestador foi excluído.
        if (!canceled || !providerId) {
            return;
        }

        await this.cacheProvider.invalidate(
            providerAppointmentsCacheKey(providerId, {
                year: getYear(date),
                month: getMonth(date) + 1,
                day: getDate(date),
            }),
        );

        await notifyProvider({
            userRepository: this.userRepository,
            notificationRepository: this.notificationRepository,
            providerId,
            clientId: userId,
            content: name => `Agendamento de ${format(date, "dd/MM/yyyy 'às' HH:mm")} cancelado por: ${name}`,
            failureMessage: 'Failed to notify the provider about the canceled appointment:',
        });
    }
}

export default CancelAppointmentService;
