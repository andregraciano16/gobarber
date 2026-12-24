import { format } from 'date-fns';

import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import notifyAppointment from './notifyAppointment';

interface IRequest {
    userRepository: IUserRepository;
    notificationRepository: INotificationRepository;
    providerId: string;
    // Nulo quando o cliente foi excluído: não há quem avisar.
    clientId: string | null;
    date: Date;
}

export default async function notifyCanceledByProvider({ providerId, clientId, date, ...repositories }: IRequest): Promise<void> {
    if (!clientId) {
        return;
    }

    const formattedDate = format(date, "dd/MM/yyyy 'às' HH:mm");

    await notifyAppointment({
        ...repositories,
        recipientId: clientId,
        authorId: providerId,
        content: name => `Seu horário de ${formattedDate} foi cancelado pelo cabeleireiro${name && `: ${name}`}`,
        failureMessage: 'Failed to notify the client about the canceled appointment:',
    });
}
