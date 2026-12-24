import { injectable, inject } from 'tsyringe';

import IUnreadNotificationDTO from '../dtos/IUnreadNotificationDTO';
import INotificationRepository from '../repositories/INotificationRepository';

export const UNREAD_NOTIFICATIONS_LIMIT = 50;

interface IRequest {
    userId: string;
}

@injectable()
class ListUnreadNotificationsService {

    constructor(
        @inject('NotificationRepository')
        private notificationRepository: INotificationRepository,
    ) { }

    public async execute({ userId }: IRequest): Promise<IUnreadNotificationDTO[]> {
        const notifications = await this.notificationRepository.findUnreadFromRecipient(
            userId,
            UNREAD_NOTIFICATIONS_LIMIT,
        );

        return notifications.map(({ id, content, created_at }) => ({ id, content, created_at }));
    }
}

export default ListUnreadNotificationsService;
