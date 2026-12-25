import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import IUserRepository from '@modules/users/repositories/IUserRepository';

export const UNKNOWN_CLIENT = 'Um cliente';
const MAX_NAME_LENGTH = 40;

// Inclui os que o Unicode classifica como letra ou símbolo, mas aparecem em branco (U+3164 e U+2800, por exemplo).
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu;

interface IRequest {
    userRepository: IUserRepository;
    notificationRepository: INotificationRepository;
    recipientId: string;
    // Quem agendou ou cancelou.
    authorId: string;
    // Sem o nome (não encontrado ou só com caracteres invisíveis), recebe um texto vazio.
    content: (authorName: string) => string;
    // Se o autor excluir a conta no meio, não avisa. Sem isto, avisa sem o nome.
    requiresAuthor?: boolean;
    failureMessage: string;
}

// Só o nome e o código: o erro do banco traz os dados gravados.
export function logFailure(message: string, err: unknown): void {
    const { name, code } = Object(err);
    console.error(message, name, code);
}

// O nome é digitado pelo usuário: sem caracteres invisíveis ou de direção, em uma linha e curto.
export function cleanName(name = ''): string {
    const visible = name.replace(/\p{Cc}/gu, ' ').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
    // Por code points, para o corte não partir um emoji ao meio.
    const characters = Array.from(visible);

    if (characters.length > MAX_NAME_LENGTH) {
        return `${characters.slice(0, MAX_NAME_LENGTH).join('').trimEnd()}…`;
    }

    return visible;
}

// Nunca lança: a operação que gerou o aviso já foi gravada.
export default async function notifyAppointment({
    userRepository,
    notificationRepository,
    recipientId,
    authorId,
    content,
    requiresAuthor,
    failureMessage,
}: IRequest): Promise<void> {
    let authorName = '';

    try {
        const author = await userRepository.findById(authorId);
        authorName = cleanName(author?.name);
    } catch (err) {
        logFailure('Failed to find the author name for the notification:', err);
    }

    try {
        const saved = await notificationRepository.create({
            recipient_id: recipientId,
            author_id: authorId,
            content: content(authorName),
        });

        // Alguém excluiu a conta: se foi o destinatário, este também não é gravado.
        if (!saved && !requiresAuthor) {
            await notificationRepository.create({ recipient_id: recipientId, author_id: null, content: content('') });
        }
    } catch (err) {
        logFailure(failureMessage, err);
    }
}
