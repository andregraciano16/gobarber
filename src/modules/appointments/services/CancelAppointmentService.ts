import { format, getYear, getMonth, getDate } from 'date-fns';
import { injectable, inject } from 'tsyringe';

import AppError from '@shared/error/AppError';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';
import { CANCELLATION_DEADLINE_HOURS, isCancelable } from '../utils/cancellationDeadline';
import notifyAppointment, { UNKNOWN_CLIENT } from '../utils/notifyAppointment';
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
        if (!appointment || ![appointment.userId, appointment.providerId].includes(userId)) {
            throw new AppError('Appointment not found', 404);
        }

        // Antes do prazo: repetir o pedido não falha, mesmo que o prazo já tenha passado.
        if (appointment.canceledAt) {
            return;
        }

        const { date, providerId, userId: clientId } = appointment;
        const byClient = clientId === userId;
        const now = Date.now();

        if (!byClient && date.getTime() <= now) {
            throw new AppError('Appointments can only be canceled before the scheduled time');
        }

        if (byClient && !isCancelable(date, now)) {
            throw new AppError(
                `Appointments can only be canceled up to ${CANCELLATION_DEADLINE_HOURS} hours before the scheduled time`,
            );
        }

        const canceled = byClient
            ? await this.appointmentsRepository.cancel(appointmentId, userId, new Date(now))
            : await this.appointmentsRepository.cancelByProvider(appointmentId, userId, new Date(now));

        // Outra requisição, do cliente ou do prestador, cancelou depois da consulta e já avisa; ou o prestador foi excluído.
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

        // O cliente foi excluído.
        if (!clientId) {
            return;
        }

        const formattedDate = format(date, "dd/MM/yyyy 'às' HH:mm");

        await notifyAppointment({
            userRepository: this.userRepository,
            notificationRepository: this.notificationRepository,
            authorId: userId,
            ...(byClient
                ? {
                    recipientId: providerId,
                    content: name => `Agendamento de ${formattedDate} cancelado por: ${name || UNKNOWN_CLIENT}`,
                    failureMessage: 'Failed to notify the provider about the canceled appointment:',
                }
                : {
                    recipientId: clientId,
                    content: name => `Seu horário de ${formattedDate} foi cancelado pelo cabeleireiro${name && `: ${name}`}`,
                    failureMessage: 'Failed to notify the client about the canceled appointment:',
                }),
        });
    }
}

export default CancelAppointmentService;
