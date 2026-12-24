import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import notifyProvider from './notifyProvider';

// Escritos como escapes: no arquivo, os caracteres seriam invisíveis.
const RIGHT_TO_LEFT_OVERRIDE = '\u202e';
const ZERO_WIDTH_SPACE = '\u200b';

describe('notifyProvider', () => {
    const nameInNotification = async (name: string) => {
        const userRepository = new FakeUsersRepository();
        const notificationRepository = new FakeNotificationRepository();
        const create = jest.spyOn(notificationRepository, 'create');
        const client = await userRepository.create({ name, email: 'client@example.com', password: 'hash' });

        await notifyProvider({
            userRepository,
            notificationRepository,
            providerId: 'provider',
            clientId: client.id,
            content: clientName => clientName,
            failureMessage: 'failure',
        });

        return create.mock.calls[0][0].content;
    };

    it.each([
        ['a direction override', `Ana ${RIGHT_TO_LEFT_OVERRIDE}Souza`, 'Ana Souza'],
        ['only zero width spaces', ZERO_WIDTH_SPACE.repeat(3), 'Um cliente'],
        ['only spaces', '   ', 'Um cliente'],
        ['line breaks and tabs', ' Ana\r\nSouza\tLima ', 'Ana Souza Lima'],
        ['40 characters', 'a'.repeat(40), 'a'.repeat(40)],
        ['100 characters', 'a'.repeat(100), `${'a'.repeat(40)}…`],
        ['an emoji at the cut', `${'a'.repeat(39)}😀bc`, `${'a'.repeat(39)}😀…`],
    ])('should clean a name with %s', async (_, name, expected) => {
        expect(await nameInNotification(name)).toBe(expected);
    });
});
