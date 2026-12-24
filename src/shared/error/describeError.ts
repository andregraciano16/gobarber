import { QueryFailedError } from 'typeorm';

import stackFrames from './stackFrames';

// Texto para o log, sem dados pessoais. No erro de consulta, a mensagem, o detail, a query e os parâmetros
// podem trazer o e-mail, o hash da senha ou o token: ficam só o que identifica o problema e a pilha.
// Dos outros erros ficam a mensagem, a pilha e o código; as demais propriedades podem trazer o que foi enviado.
export default function describeError(err: unknown): string {
    const { name, code, table, constraint, stack } = Object(err);

    if (err instanceof QueryFailedError) {
        const fields = Object.entries({ code, table, constraint })
            .filter(([, value]) => value)
            .map(([field, value]) => `${field}=${value}`);
        return [[name, ...fields].join(' '), ...stackFrames(err)].join('\n    ');
    }

    return [stack ?? String(err), code && `code=${code}`].filter(Boolean).join('\n');
}
