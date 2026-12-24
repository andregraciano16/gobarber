import Redis, { RedisOptions } from 'ioredis';
import ICacheProvider, { LIST_PREFIXES, ListKey, ListPrefix } from '../models/ICacheProvider';
import cacheConfig from '@config/cache';

// Uma requisição faz no máximo duas operações em sequência: a espera total fica perto de 1 s.
const OPERATION_TIMEOUT_MS = 500;
const CONNECT_TIMEOUT_MS = 1000;
const CLEAN_RETRY_MS = 1000;

const LIST_TTL_SECONDS = 60 * 60;
const INVALIDATION_TTL_SECONDS = 10;

// Não grava uma lista invalidada há pouco: ela pode ter sido lida do banco antes da mudança.
// KEYS: a lista e as marcas que valem para ela. ARGV: conteúdo e validade.
export const saveScript = `
if redis.call('exists', unpack(KEYS, 2)) > 0 then
  return 0
end
redis.call('set', KEYS[1], ARGV[1], 'EX', ARGV[2], 'NX')
return 1
`;

// Em localhost, ECONNREFUSED chega como AggregateError, sem mensagem.
const reasonOf = (err: NodeJS.ErrnoException) => err.message || err.code;

const invalidationKey = (name: string) => `cache-invalidated:${name}`;

// 'a:b:c' é apagada por invalidate('a:b:c') e por invalidatePrefix('a' ou 'a:b').
const invalidationKeysOf = (key: string) =>
    key.split(':').map((_, index, parts) => invalidationKey(parts.slice(0, index + 1).join(':')));

function createClient(options: RedisOptions = {}): Redis {
    return new Redis({
        ...cacheConfig.config.redis,
        ...options,
        // Falha rápido, sem fila nem reenvio: sem o cache, a lista vem do banco.
        enableOfflineQueue: false,
        maxRetriesPerRequest: 0,
        connectTimeout: CONNECT_TIMEOUT_MS,
        commandTimeout: OPERATION_TIMEOUT_MS,
        // Derruba a conexão que parou de responder.
        socketTimeout: OPERATION_TIMEOUT_MS,
    });
}

// A marca vem antes de apagar: uma lista antiga gravada no meio também é recusada ou apagada.
async function markInvalidated(client: Redis, name: string): Promise<void> {
    await client.set(invalidationKey(name), 1, 'EX', INVALIDATION_TTL_SECONDS);
}

async function deletePrefix(client: Redis, prefix: ListPrefix): Promise<void> {
    await markInvalidated(client, prefix);

    let cursor = '0';
    do {
        const [next, keys] = await client.scan(cursor, 'MATCH', `${prefix}:*`, 'COUNT', 1000);
        if (keys.length > 0) {
            await client.del(...keys);
        }
        cursor = next;
    } while (cursor !== '0');
}

// Para comandos, fora da API: uma tentativa só, que rejeita se as listas não foram apagadas.
export async function clearCachedLists(
    prefix: ListPrefix,
    client = createClient({ lazyConnect: true, retryStrategy: () => null }),
): Promise<void> {
    // Sem isto, o ioredis escreve cada falha no console; quem chama recebe a do comando.
    client.on('error', () => undefined);

    try {
        await client.connect();
        await deletePrefix(client, prefix);
    } finally {
        client.disconnect();
    }
}

// Depois de qualquer falha (e ao conectar pela primeira vez) uma invalidação pode ter se perdido:
// o cache fica fora de uso, sem espera, até as listas serem apagadas.
export default class RedisCacheProvider implements ICacheProvider {

    private available = false;

    private cleaning = false;

    // Falhas e invalidações não feitas: se mudar durante a limpeza, ela recomeça.
    private missed = 0;

    private outageLogged = false;

    constructor(private client: Redis = createClient()) {
        client.on('ready', () => this.clean());
        client.on('close', () => this.suspend('connection closed'));
        client.on('error', err => this.suspend(reasonOf(err)));
    }

    public async save(key: ListKey, value: unknown): Promise<void> {
        const keys = [key, ...invalidationKeysOf(key)];

        await this.attempt(() =>
            this.client.eval(saveScript, keys.length, ...keys, JSON.stringify(value), LIST_TTL_SECONDS),
        );
    }

    public async recover<T>(key: ListKey): Promise<T | null> {
        const data = await this.attempt(() => this.client.get(key));
        if(!data) {
            return null;
        }
        try {
            return JSON.parse(data) as T;
        } catch {
            // Sem apagar, a lista nova não seria gravada por cima.
            await this.invalidate(key);
            return null;
        }
    }

    public async  invalidate(key: ListKey): Promise<void> {
        await this.attemptInvalidation(async () => {
            await markInvalidated(this.client, key);
            await this.client.del(key);
        });
    }
    
    public async  invalidatePrefix(prefix: ListPrefix): Promise<void> {
        await this.attemptInvalidation(() => deletePrefix(this.client, prefix));
    }

    private async attemptInvalidation(operation: () => Promise<void>): Promise<void> {
        if (!this.available) {
            this.missed += 1;
        }
        await this.attempt(operation);
    }

    private async attempt<T>(operation: () => Promise<T>): Promise<T | null> {
        if (!this.available) {
            return null;
        }

        let timer: NodeJS.Timeout | undefined;
        // O limite do cliente é por comando; este é o da operação inteira.
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('operation timed out')), OPERATION_TIMEOUT_MS);
        });

        try {
            return await Promise.race([operation(), timeout]);
        } catch (err) {
            this.suspend(reasonOf(err as NodeJS.ErrnoException));
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    // Registra só a mensagem: o erro do cliente traz a chave e o conteúdo do comando.
    private suspend(reason: string | undefined): void {
        this.available = false;
        this.missed += 1;

        if (!this.outageLogged) {
            this.outageLogged = true;
            console.error('Cache unavailable, reading from the database:', reason);
        }

        this.clean();
    }

    private async clean(): Promise<void> {
        // Sem conexão, o próximo 'ready' limpa.
        if (this.available || this.cleaning || this.client.status !== 'ready') {
            return;
        }

        this.cleaning = true;

        try {
            let missed: number;
            do {
                missed = this.missed;
                for (const prefix of LIST_PREFIXES) {
                    await deletePrefix(this.client, prefix);
                }
            } while (missed !== this.missed);

            this.available = true;

            if (this.outageLogged) {
                this.outageLogged = false;
                console.log('Cache available again, old lists deleted');
            }
        } catch {
            setTimeout(() => this.clean(), CLEAN_RETRY_MS).unref();
        } finally {
            this.cleaning = false;
        }
    }


}
