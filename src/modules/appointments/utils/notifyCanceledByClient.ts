import { format } from 'date-fns';

import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import notifyAppointment, { UNKNOWN_CLIENT } from './notifyAppointment';

interface IRequest {
    userRepository: IUserRepository;
    notificationRepository: INotificationRepository;
    clientId: string;
    providerId: string;
    date: Date;
}

export const canceledByClientText = (date: Date, name: string) =>
    `Agendamento de ${format(date, "dd/MM/yyyy 'às' HH:mm")} cancelado por: ${name || UNKNOWN_CLIENT}`;

export default async function notifyCanceledByClient({ clientId, providerId, date, ...repositories }: IRequest): Promise<void> {
    await notifyAppointment({
        ...repositories,
        recipientId: providerId,
        authorId: clientId,
        content: name => canceledByClientText(date, name),
        failureMessage: 'Failed to notify the provider about the canceled appointment:',
    });
}
