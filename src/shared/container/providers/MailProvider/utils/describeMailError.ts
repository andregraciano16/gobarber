import stackFrames from '@shared/error/stackFrames';

const safeFields = ['name', 'code', 'originalCode', 'syscall', 'timeoutType', 'responseCode', 'command'];

// Só o que é seguro registrar. A mensagem, o response e o rejected dos erros do nodemailer repetem a
// resposta do servidor e o destinatário, e podem trazer o e-mail do usuário, o login ou o link.
export default function describeMailError(err: unknown): string {
    const fields = Object(err);
    return safeFields
        .filter(field => fields[field])
        .map(field => `${field}=${fields[field]}`)
        .concat((!fields.code && stackFrames(fields)[0]) || [])
        .join(' ');
}
