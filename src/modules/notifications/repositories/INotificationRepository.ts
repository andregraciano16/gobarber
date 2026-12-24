import ICreateNotificationDTO from '../dtos/ICreateNotificationDTO';
import Notification from '../infra/typeorm/entities/Notification';

export default interface INotificationRepository {
    create(data: ICreateNotificationDTO): Promise<Notification>;
    // Os mais recentes primeiro, com o id como desempate.
    findUnreadFromRecipient(recipientId: string, limit: number): Promise<Notification[]>;
    // Ignora os ids de outros destinatários e os já lidos.
    markAsRead(ids: string[], recipientId: string): Promise<void>;
}