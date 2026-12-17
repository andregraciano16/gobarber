import { Repository } from 'typeorm';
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
}

export default NotificationRepository;
