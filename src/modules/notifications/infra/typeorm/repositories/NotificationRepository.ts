import { randomUUID } from 'crypto';
import { In, Repository } from 'typeorm';
import AppDataSource from '@shared/infra/typeorm/data-source';
import { lockActiveUsers, lockInOrder } from '@shared/infra/typeorm/locks';

import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import ICreateNotificationDTO from '@modules/notifications/dtos/ICreateNotificationDTO';
import Notification from '../entities/Notification';

class NotificationRepository implements INotificationRepository {
    private ormRepository: Repository<Notification>;

    constructor() {
        this.ormRepository = AppDataSource.getRepository(Notification);
    }

    public async create({ content, recipient_id, author_id }: ICreateNotificationDTO): Promise<Notification | undefined> {
        const userIds = author_id ? [recipient_id, author_id] : [recipient_id];

        return this.ormRepository.manager.transaction('READ COMMITTED', async manager => {
            // Uma exclusão simultânea ou espera este aviso e o apaga, ou termina antes e ele não é gravado.
            const users = await lockActiveUsers(manager, userIds);
            if (users.length < userIds.length) {
                return undefined;
            }
            return manager.save(this.ormRepository.create({ content, recipient_id, author_id }));
        });
    }

    public async createMany(data: ICreateNotificationDTO[]): Promise<void> {
        if (data.length === 0) {
            return;
        }

        const peopleOf = ({ recipient_id, author_id }: ICreateNotificationDTO) =>
            author_id ? [recipient_id, author_id] : [recipient_id];

        await this.ormRepository.manager.transaction('READ COMMITTED', async manager => {
            // A mesma proteção de create, para todos.
            const users = await lockActiveUsers(manager, [...new Set(data.flatMap(peopleOf))]);
            const active = new Set(users.map(({ id }) => id));
            const allowed = data.filter(notification => peopleOf(notification).every(id => active.has(id)));
            // O created_at é o mesmo, e a lista desempata pelo id: em ordem crescente, mantêm a dos avisos.
            const ids = allowed.map(() => randomUUID()).sort();
            if (allowed.length > 0) {
                await manager.insert(
                    Notification,
                    allowed.map(({ content, recipient_id, author_id }, index) => ({
                        id: ids[index], content, recipient_id, author_id,
                    })),
                );
            }
        });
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
        const unread = { id: In(ids), recipient_id: recipientId, read: false };
        await this.ormRepository.manager.transaction('READ COMMITTED', async manager => {
            await lockInOrder(manager, Notification, unread);
            await manager.update(Notification, unread, { read: true });
        });
    }
}

export default NotificationRepository;
