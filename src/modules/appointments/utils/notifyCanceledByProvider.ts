import { format } from 'date-fns';

import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import notifyAppointment from './notifyAppointment';

interface IRequest {
    userRepository: IUserRepository;
    notificationRepository: INotificationRepository;
    providerId: string;
    // Nulo quando o agendamento está sem cliente: não há quem avisar.
    clientId: string | null;
    date: Date;
}

export const canceledByProviderText = (date: Date, name: string) =>
    `Seu horário de ${format(date, "dd/MM/yyyy 'às' HH:mm")} foi cancelado pelo cabeleireiro${name && `: ${name}`}`;

export default async function notifyCanceledByProvider({ providerId, clientId, date, ...repositories }: IRequest): Promise<void> {
    if (!clientId) {
        return;
    }

    await notifyAppointment({
        ...repositories,
        recipientId: clientId,
        authorId: providerId,
        content: name => canceledByProviderText(date, name),
        failureMessage: 'Failed to notify the client about the canceled appointment:',
    });
}
