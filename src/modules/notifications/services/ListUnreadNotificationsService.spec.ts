import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import ListUnreadNotificationsService from './ListUnreadNotificationsService';

let notifications: FakeNotificationRepository;
let listUnread: ListUnreadNotificationsService;

describe('ListUnreadNotifications', () => {
    beforeEach(() => {
        notifications = new FakeNotificationRepository();
        listUnread = new ListUnreadNotificationsService(notifications);
    });

    const notify = async (content: string, minute: number, recipient_id = 'user') => {
        const notification = (await notifications.create({ recipient_id, author_id: null, content }))!;
        notification.created_at = new Date(2020, 4, 10, 13, minute);
        return notification;
    };

    it('should list only the unread notifications of the user, with the public fields', async () => {
        const read = await notify('read', 1);
        const { id, created_at } = await notify('unread', 2);
        await notify('of someone else', 3, 'other');
        await notifications.markAsRead([read.id], 'user');

        expect(await listUnread.execute({ userId: 'user' })).toStrictEqual([{ id, content: 'unread', created_at }]);
    });

    it('should list the newest first, breaking ties by id', async () => {
        await notify('old', 1);
        const tied = [await notify('tied', 2), await notify('tied', 2)];
        await notify('new', 3);

        const list = await listUnread.execute({ userId: 'user' });

        expect(list.map(({ content }) => content)).toEqual(['new', 'tied', 'tied', 'old']);
        expect(list.slice(1, 3).map(({ id }) => id)).toEqual(tied.map(({ id }) => id).sort().reverse());
    });

    it('should list at most the 50 newest', async () => {
        for (let minute = 0; minute < 51; minute += 1) {
            await notify(String(minute), minute);
        }

        const list = await listUnread.execute({ userId: 'user' });

        expect(list).toHaveLength(50);
        expect(list[0].content).toBe('50');
        expect(list[49].content).toBe('1');
    });
});
