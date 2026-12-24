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

    public async findUnreadFromRecipient(recipientId: string, limit: number): Promise<Notification[]> {
        return this.notifications
            .filter(notification => notification.recipient_id === recipientId && !notification.read)
            .sort((a, b) => b.created_at.getTime() - a.created_at.getTime() || b.id.localeCompare(a.id))
            .slice(0, limit);
    }

    public async markAsRead(ids: string[], recipientId: string): Promise<void> {
        this.notifications
            .filter(({ id, recipient_id, read }) => ids.includes(id) && recipient_id === recipientId && !read)
            .forEach(notification => Object.assign(notification, { read: true, updated_at: new Date() }));
    }
}

export default FakeNotificationRepository;
