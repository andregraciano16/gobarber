import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import MarkNotificationsAsReadService from './MarkNotificationsAsReadService';

describe('MarkNotificationsAsRead', () => {
    afterEach(() => {
        jest.useRealTimers();
    });

    it('should mark only the own ones and change updated_at only the first time', async () => {
        jest.useFakeTimers({ now: new Date(2020, 4, 10, 13) });
        const notifications = new FakeNotificationRepository();
        const markAsRead = new MarkNotificationsAsReadService(notifications);
        const own = (await notifications.create({ recipient_id: 'user', author_id: null, content: 'own' }))!;
        const other = (await notifications.create({ recipient_id: 'other', author_id: null, content: 'other' }))!;
        const ids = [own.id, other.id, 'missing'];

        jest.setSystemTime(new Date(2020, 4, 10, 14));
        await markAsRead.execute({ ids, userId: 'user' });
        jest.setSystemTime(new Date(2020, 4, 10, 15));
        await markAsRead.execute({ ids, userId: 'user' });

        expect(own).toMatchObject({ read: true, updated_at: new Date(2020, 4, 10, 14) });
        expect(other).toMatchObject({ read: false, updated_at: new Date(2020, 4, 10, 13) });
    });
});
