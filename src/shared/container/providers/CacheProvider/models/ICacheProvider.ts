// Nenhum método falha nem demora: sem o cache, recover devolve null e os outros não fazem nada.
// O provider se encarrega de não devolver depois uma lista cuja invalidação se perdeu.

// Toda chave começa com um destes prefixos: são as listas apagadas depois de uma queda.
// Um prefixo novo precisa entrar aqui, ou não compila.
export const LIST_PREFIXES = ['providers-list', 'provider-appointments'] as const;

export type ListPrefix = typeof LIST_PREFIXES[number];
export type ListKey = `${ListPrefix}:${string}`;

export default interface ICacheProvider {

    save(key: ListKey, value: unknown): Promise<void>;
    recover<T>(key: ListKey): Promise<T | null>;
    invalidate(key: ListKey): Promise<void>;
    invalidatePrefix(prefix: ListPrefix): Promise<void>;

}
