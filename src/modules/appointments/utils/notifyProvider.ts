import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import IUserRepository from '@modules/users/repositories/IUserRepository';

const UNKNOWN_CLIENT = 'Um cliente';
const MAX_NAME_LENGTH = 40;

interface IRequest {
    userRepository: IUserRepository;
    notificationRepository: INotificationRepository;
    providerId: string;
    clientId: string;
    content: (clientName: string) => string;
    failureMessage: string;
}

// Só o nome e o código: o erro do banco traz os dados gravados.
function logFailure(message: string, err: unknown): void {
    const { name, code } = Object(err);
    console.error(message, name, code);
}

// O nome é digitado pelo cliente: sem caracteres invisíveis ou de direção, em uma linha e curto.
function cleanName(name = ''): string {
    const visible = name.replace(/\p{Cc}/gu, ' ').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
    // Por code points, para o corte não partir um emoji ao meio.
    const characters = Array.from(visible);

    if (characters.length > MAX_NAME_LENGTH) {
        return `${characters.slice(0, MAX_NAME_LENGTH).join('').trimEnd()}…`;
    }

    return visible || UNKNOWN_CLIENT;
}

// Nunca lança: a operação que gerou o aviso já foi gravada.
export default async function notifyProvider({
    userRepository,
    notificationRepository,
    providerId,
    clientId,
    content,
    failureMessage,
}: IRequest): Promise<void> {
    let clientName = UNKNOWN_CLIENT;

    try {
        const client = await userRepository.findById(clientId);
        clientName = cleanName(client?.name);
    } catch (err) {
        logFailure('Failed to find the client name for the notification:', err);
    }

    try {
        await notificationRepository.create({ recipient_id: providerId, content: content(clientName) });
    } catch (err) {
        logFailure(failureMessage, err);
    }
}
