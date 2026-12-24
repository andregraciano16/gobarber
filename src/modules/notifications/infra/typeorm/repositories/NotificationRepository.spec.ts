import { In } from 'typeorm';

import AppDataSource from '@shared/infra/typeorm/data-source';
import NotificationRepository from './NotificationRepository';

jest.mock('@shared/infra/typeorm/data-source', () => ({
    __esModule: true,
    default: { getRepository: jest.fn() },
}));

const ormRepository = {
    find: jest.fn(),
    update: jest.fn(),
};

describe('NotificationRepository', () => {
    let notificationRepository: NotificationRepository;

    beforeEach(() => {
        (AppDataSource.getRepository as jest.Mock).mockReturnValue(ormRepository);
        notificationRepository = new NotificationRepository();
    });

    it('should search the unread ones of the recipient, newest first, up to the limit', async () => {
        await notificationRepository.findUnreadFromRecipient('user', 50);

        expect(ormRepository.find).toHaveBeenCalledWith({
            where: { recipient_id: 'user', read: false },
            order: { created_at: 'DESC', id: 'DESC' },
            take: 50,
        });
    });

    it('should update only the unread ones of the recipient', async () => {
        await notificationRepository.markAsRead(['a', 'b'], 'user');

        expect(ormRepository.update).toHaveBeenCalledWith(
            { id: In(['a', 'b']), recipient_id: 'user', read: false },
            { read: true },
        );
    });
});
