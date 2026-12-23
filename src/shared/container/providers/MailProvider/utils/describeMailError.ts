const safeFields = ['name', 'code', 'originalCode', 'syscall', 'timeoutType', 'responseCode', 'command'];

// Primeira linha "at ..." da pilha. A pilha começa pela mensagem, que pode ter várias linhas e imitar
// uma "at ...": só vale o que vem logo depois da mensagem inteira. Se ela mudou desde a criação do
// erro, não dá para separar as duas, e nada é registrado.
function firstFrame({ name, message, stack }: Record<string, unknown>): string | undefined {
    // Sem mensagem, o Node escreve só o nome; o ts-node e o Jest, o nome e os dois-pontos.
    const headers = message ? [`${name}: ${message}`] : [`${name}`, `${name}: `];
    const header = headers.find(start => typeof stack === 'string' && stack.startsWith(`${start}\n    at `));
    return header && String(stack).slice(header.length + 1).split('\n')[0].trim();
}

// Só o que é seguro registrar. A mensagem, o response e o rejected dos erros do nodemailer repetem a
// resposta do servidor e o destinatário, e podem trazer o e-mail do usuário, o login ou o link.
export default function describeMailError(err: unknown): string {
    const fields = Object(err);
    return safeFields
        .filter(field => fields[field])
        .map(field => `${field}=${fields[field]}`)
        .concat((!fields.code && firstFrame(fields)) || [])
        .join(' ');
}
