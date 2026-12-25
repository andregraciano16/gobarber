import FakeNotificationRepository from '@modules/notifications/repositories/fakes/FakeNotificationRepository';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import notifyAppointment from './notifyAppointment';

// Escritos como escapes: no arquivo, os caracteres seriam invisíveis.
const RIGHT_TO_LEFT_OVERRIDE = '\u202e';
const ZERO_WIDTH_SPACE = '\u200b';
const BLANK_LETTERS = '\u3164\u115f\uffa0\u034f\ufe0f\u2800';

describe('notifyAppointment', () => {
    // O nome não pode ser gravado depois da exclusão, que já apagou os avisos da pessoa.
    it.each([
        ['without the name when the author', false, 'author', ['']],
        ['nothing when the author, required,', true, 'author', []],
        ['nothing when the recipient', false, 'recipient', []],
    ])('should save %s deletes the account after the search for the name', async (_, requiresAuthor, who, saved) => {
        const userRepository = new FakeUsersRepository();
        const notificationRepository = new FakeNotificationRepository(userRepository);
        const [author, recipient] = await Promise.all(
            ['Ana', 'Bia'].map(name => userRepository.create({ name, email: `${name}@example.com`, password: 'hash' })),
        );
        jest.spyOn(userRepository, 'findById').mockImplementationOnce(async () => {
            userRepository.deleteUser(who === 'author' ? author.id : recipient.id);
            return author;
        });

        await notifyAppointment({
            userRepository,
            notificationRepository,
            recipientId: recipient.id,
            authorId: author.id,
            content: authorName => authorName,
            requiresAuthor,
            failureMessage: 'failure',
        });

        const notifications = await notificationRepository.findUnreadFromRecipient(recipient.id, 50);
        expect(notifications.map(({ content }) => content)).toEqual(saved);
    });

    const nameInNotification = async (name: string) => {
        const userRepository = new FakeUsersRepository();
        const notificationRepository = new FakeNotificationRepository();
        const create = jest.spyOn(notificationRepository, 'create');
        const author = await userRepository.create({ name, email: 'author@example.com', password: 'hash' });

        await notifyAppointment({
            userRepository,
            notificationRepository,
            recipientId: 'recipient',
            authorId: author.id,
            content: authorName => authorName,
            failureMessage: 'failure',
        });

        return create.mock.calls[0][0].content;
    };

    it.each([
        ['a direction override', `Ana ${RIGHT_TO_LEFT_OVERRIDE}Souza`, 'Ana Souza'],
        ['only zero width spaces', ZERO_WIDTH_SPACE.repeat(3), ''],
        ...Array.from(BLANK_LETTERS, (blank): [string, string, string] => [
            `only U+${blank.charCodeAt(0).toString(16)}`, blank.repeat(3), '',
        ]),
        ['blank letters in the middle', `Ana ${BLANK_LETTERS}Souza`, 'Ana Souza'],
        ['only spaces', '   ', ''],
        ['line breaks and tabs', ' Ana\r\nSouza\tLima ', 'Ana Souza Lima'],
        ['40 characters', 'a'.repeat(40), 'a'.repeat(40)],
        ['100 characters', 'a'.repeat(100), `${'a'.repeat(40)}…`],
        ['an emoji at the cut', `${'a'.repeat(39)}😀bc`, `${'a'.repeat(39)}😀…`],
    ])('should clean a name with %s', async (_, name, expected) => {
        expect(await nameInNotification(name)).toBe(expected);
    });
});
