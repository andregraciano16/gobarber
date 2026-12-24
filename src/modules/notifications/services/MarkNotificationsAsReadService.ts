import { injectable, inject } from 'tsyringe';

import INotificationRepository from '../repositories/INotificationRepository';

interface IRequest {
    ids: string[];
    userId: string;
}

@injectable()
class MarkNotificationsAsReadService {

    constructor(
        @inject('NotificationRepository')
        private notificationRepository: INotificationRepository,
    ) { }

    public async execute({ ids, userId }: IRequest): Promise<void> {
        await this.notificationRepository.markAsRead(ids, userId);
    }
}

export default MarkNotificationsAsReadService;
