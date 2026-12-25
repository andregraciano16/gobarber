import ICreateNotificationDTO from '@modules/notifications/dtos/ICreateNotificationDTO';
import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import IDeletedUserDTO from '../dtos/IDeletedUserDTO';
import { logFailure } from './notifyAppointment';
import { canceledByClientText } from './notifyCanceledByClient';
import { canceledByProviderText } from './notifyCanceledByProvider';

interface IRequest {
    notificationRepository: INotificationRepository;
    // Quem excluiu a conta.
    userId: string;
    canceled: IDeletedUserDTO['canceled'];
}

// Avisa a outra parte de cada agendamento, sem o nome, tudo de uma vez: um barbeiro pode ter centenas. Nunca lança: a
// exclusão já foi gravada.
export default async function notifyAccountDeleted({ notificationRepository, userId, canceled }: IRequest): Promise<void> {
    const notices = canceled.flatMap(({ userId: clientId, providerId, date }): ICreateNotificationDTO[] => {
        const byClient = clientId === userId;
        const recipientId = byClient ? providerId : clientId;
        const content = byClient ? canceledByClientText(date, '') : canceledByProviderText(date, '');
        return recipientId ? [{ recipient_id: recipientId, author_id: null, content }] : [];
    });

    try {
        await notificationRepository.createMany(notices);
    } catch (err) {
        logFailure('Failed to notify about the appointments canceled by the account deletion:', err);
    }
}
