import { randomUUID } from 'crypto';

import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import ICreateNotificationDTO from '@modules/notifications/dtos/ICreateNotificationDTO';

import Notification from '../../infra/typeorm/entities/Notification';

class FakeNotificationRepository implements INotificationRepository {
    private notifications: Notification[] = [];

    public async create({ content, recipient_id }: ICreateNotificationDTO): Promise<Notification> {
        const notification = new Notification();
        Object.assign(notification, {
            id: randomUUID(),
            content,
            recipient_id,
            read: false,
            created_at: new Date(),
            updated_at: new Date(),
        });
        this.notifications.push(notification);
        return notification;
    }
}

export default FakeNotificationRepository;
