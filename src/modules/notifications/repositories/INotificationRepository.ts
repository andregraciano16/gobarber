import ICreateNotificationDTO from '../dtos/ICreateNotificationDTO';
import Notification from '../infra/typeorm/entities/Notification';

export default interface INotificationRepository {
    // Não grava, e devolve undefined, se o autor ou o destinatário excluiu a conta.
    create(data: ICreateNotificationDTO): Promise<Notification | undefined>;
    // Grava todos de uma vez, menos os de quem excluiu a conta. Na lista, o último do array é o mais recente.
    createMany(data: ICreateNotificationDTO[]): Promise<void>;
    // Os mais recentes primeiro, com o id como desempate.
    findUnreadFromRecipient(recipientId: string, limit: number): Promise<Notification[]>;
    // Ignora os ids de outros destinatários e os já lidos.
    markAsRead(ids: string[], recipientId: string): Promise<void>;
}