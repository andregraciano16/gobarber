// Linhas "at ..." da pilha, sem a mensagem. A pilha começa pela mensagem, que pode ter várias linhas e
// imitar uma "at ...": só vale o que vem logo depois da mensagem inteira. Se ela mudou desde a criação
// do erro, não dá para separar as duas, e nada é devolvido.
export default function stackFrames(err: unknown): string[] {
    const { name, message, stack } = Object(err);
    // Sem mensagem, o Node escreve só o nome; o ts-node e o Jest, o nome e os dois-pontos.
    const headers = message ? [`${name}: ${message}`] : [`${name}`, `${name}: `];
    const header = headers.find(start => typeof stack === 'string' && stack.startsWith(`${start}\n    at `));
    return header === undefined ? [] : String(stack).slice(header.length + 1).split('\n').map(line => line.trim());
}
