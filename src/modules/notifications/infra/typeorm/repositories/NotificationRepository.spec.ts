import { In } from 'typeorm';

import AppDataSource from '@shared/infra/typeorm/data-source';
import User from '@modules/users/infra/typeorm/entities/User';
import Notification from '../entities/Notification';
import NotificationRepository from './NotificationRepository';

jest.mock('@shared/infra/typeorm/data-source', () => ({
    __esModule: true,
    default: { getRepository: jest.fn() },
}));

const manager: Record<string, jest.Mock> = {
    find: jest.fn(),
    insert: jest.fn(),
    save: jest.fn(async notification => notification),
    update: jest.fn(),
    transaction: jest.fn((_, run) => run(manager)),
};

const ormRepository = {
    manager,
    create: jest.fn(data => ({ ...data })),
    find: jest.fn(),
};

describe('NotificationRepository', () => {
    let notificationRepository: NotificationRepository;

    beforeEach(() => {
        (AppDataSource.getRepository as jest.Mock).mockReturnValue(ormRepository);
        notificationRepository = new NotificationRepository();
    });

    it.each([
        ['both', { recipient_id: 'user', author_id: 'author' }, ['user', 'author']],
        ['only the recipient, without an author', { recipient_id: 'user', author_id: null }, ['user']],
    ])('should save after locking %s', async (_, people, ids) => {
        const data = { ...people, content: 'a' };
        manager.find.mockResolvedValueOnce(ids.map(id => ({ id })));

        await expect(notificationRepository.create(data)).resolves.toEqual(data);

        expect(manager.transaction).toHaveBeenCalledWith('READ COMMITTED', expect.any(Function));
        expect(manager.find).toHaveBeenCalledWith(
            User,
            expect.objectContaining({ where: { id: In(ids) }, order: { id: 'ASC' }, lock: { mode: 'pessimistic_read' } }),
        );
        expect(manager.save.mock.calls).toEqual([[data]]);
    });

    it('should not save when someone deleted the account', async () => {
        manager.find.mockResolvedValueOnce([{ id: 'user' }]);

        await expect(
            notificationRepository.create({ recipient_id: 'user', author_id: 'deleted', content: 'a' }),
        ).resolves.toBeUndefined();

        expect(manager.save).not.toHaveBeenCalled();
    });

    it('should save many in a single insert, in order, except those of who deleted the account', async () => {
        const notice = (recipient_id: string, content: string, author_id: string | null = null) => ({ recipient_id, author_id, content });
        const [first, second, last] = [notice('user', 'a'), notice('other', 'b', 'user'), notice('user', 'c')];
        manager.find.mockResolvedValueOnce([{ id: 'other' }, { id: 'user' }]);

        await notificationRepository.createMany([
            first, notice('deleted', 'x'), second, notice('user', 'y', 'deleted'), last,
        ]);

        expect(manager.transaction).toHaveBeenCalledWith('READ COMMITTED', expect.any(Function));
        expect(manager.find.mock.calls).toEqual([[
            User,
            expect.objectContaining({
                where: { id: In(['user', 'deleted', 'other']) },
                order: { id: 'ASC' },
                lock: { mode: 'pessimistic_read' },
            }),
        ]]);
        expect(manager.insert.mock.calls).toEqual([
            [Notification, [first, second, last].map(saved => ({ ...saved, id: expect.any(String) }))],
        ]);
        const ids = manager.insert.mock.calls[0][1].map(({ id }: Notification) => id);
        expect(ids).toEqual([...new Set(ids)].sort());
    });

    it('should not insert when there is nothing to save', async () => {
        await notificationRepository.createMany([]);
        expect(manager.transaction).not.toHaveBeenCalled();

        manager.find.mockResolvedValueOnce([]);
        await notificationRepository.createMany([{ recipient_id: 'deleted', author_id: null, content: 'a' }]);
        expect(manager.insert).not.toHaveBeenCalled();
    });

    it('should search the unread ones of the recipient, newest first, up to the limit', async () => {
        await notificationRepository.findUnreadFromRecipient('user', 50);

        expect(ormRepository.find).toHaveBeenCalledWith({
            where: { recipient_id: 'user', read: false },
            order: { created_at: 'DESC', id: 'DESC' },
            take: 50,
        });
    });

    it('should lock in order and update only the unread ones of the recipient', async () => {
        const unread = { id: In(['a', 'b']), recipient_id: 'user', read: false };

        await notificationRepository.markAsRead(['a', 'b'], 'user');

        expect(manager.find).toHaveBeenCalledWith(
            Notification,
            { where: unread, order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' } },
        );
        expect(manager.update.mock.calls).toEqual([[Notification, unread, { read: true }]]);
        expect(manager.find.mock.invocationCallOrder[0]).toBeLessThan(manager.update.mock.invocationCallOrder[0]);
    });
});
