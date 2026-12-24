import { In, Repository } from 'typeorm';
import AppDataSource from '@shared/infra/typeorm/data-source';

import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import ICreateNotificationDTO from '@modules/notifications/dtos/ICreateNotificationDTO';
import Notification from '../entities/Notification';

class NotificationRepository implements INotificationRepository {
    private ormRepository: Repository<Notification>;

    constructor() {
        this.ormRepository = AppDataSource.getRepository(Notification);
    }

    public async create({ content, recipient_id }: ICreateNotificationDTO): Promise<Notification> {
        const notification = this.ormRepository.create({ content, recipient_id });
        await this.ormRepository.save(notification);
        return notification;
    }

    public async findUnreadFromRecipient(recipientId: string, limit: number): Promise<Notification[]> {
        return this.ormRepository.find({
            where: { recipient_id: recipientId, read: false },
            order: { created_at: 'DESC', id: 'DESC' },
            take: limit,
        });
    }

    public async markAsRead(ids: string[], recipientId: string): Promise<void> {
        // Só os não lidos: repetir o pedido não muda o updated_at.
        await this.ormRepository.update({ id: In(ids), recipient_id: recipientId, read: false }, { read: true });
    }
}

export default NotificationRepository;
