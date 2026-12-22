import Redis from 'ioredis';
import { RateLimiterRedis } from 'rate-limiter-flexible';

import cacheConfig from '@config/cache';
import { IAttempt } from '../models/IAttemptLimiterProvider';
import BaseAttemptLimiterProvider, { createLimiters, Limiters } from './BaseAttemptLimiterProvider';
import MemoryAttemptLimiter from './MemoryAttemptLimiter';
import { FAIL, HIT, PENDING_RETRY_MS } from './operations';

const REDIS_TIMEOUT_MS = 1000;
const WARNING_INTERVAL_MS = 60 * 1000;

// Substitui o script padrão da biblioteca, que não separa reserva de falha: com um número só,
// devolver uma reserva poderia desfazer um bloqueio ou deixar a contagem negativa.
// ARGV (definidos pela biblioteca): operação, duração do bloqueio, limite, janela.
// Só um bloqueio por falhas confirmadas responde com o tempo restante da chave.
// Se o processo morrer entre a reserva e a resposta, a vaga fica presa só até a chave expirar.
export const attemptScript = `
local operation = tonumber(ARGV[1])
local limit = tonumber(ARGV[3])
local pending = tonumber(redis.call('hget', KEYS[1], 'pending') or '0')
local failed = tonumber(redis.call('hget', KEYS[1], 'failed') or '0')

if operation > 0 then
  if failed >= limit then
    return {limit + 1, redis.call('pttl', KEYS[1])}
  end
  if pending + failed >= limit then
    return {limit + 1, ${PENDING_RETRY_MS}}
  end
  if operation == ${HIT} then
    failed = failed + 1
  else
    pending = pending + 1
  end
else
  pending = math.max(pending - 1, 0)
  if operation == ${FAIL} then
    failed = failed + 1
  end
end

if pending + failed == 0 then
  redis.call('del', KEYS[1])
  return {0, 0}
end

redis.call('hset', KEYS[1], 'pending', pending, 'failed', failed)
if operation == ${FAIL} and failed == limit then
  redis.call('expire', KEYS[1], ARGV[2])
elseif redis.call('pttl', KEYS[1]) < 0 then
  redis.call('expire', KEYS[1], ARGV[4])
end

return {pending + failed, redis.call('pttl', KEYS[1])}
`;

function createClient(): Redis {
    return new Redis({
        ...cacheConfig.config.redis,
        // Falha rápido, sem fila nem reenvio: quem assume é a contagem em memória.
        enableOfflineQueue: false,
        maxRetriesPerRequest: 0,
        connectTimeout: REDIS_TIMEOUT_MS,
        commandTimeout: REDIS_TIMEOUT_MS,
        // Derruba a conexão que parou de responder: só a primeira requisição espera o tempo limite.
        socketTimeout: REDIS_TIMEOUT_MS,
    });
}

export default class RedisAttemptLimiterProvider extends BaseAttemptLimiterProvider {

    protected limiters: Limiters;

    private memoryLimiters: Limiters;

    private firstConnection: Promise<void>;

    private nextWarning = 0;

    constructor(client: Redis = createClient()) {
        super();

        this.firstConnection = this.watchConnection(client);

        this.memoryLimiters = createLimiters((_, { points, duration }) =>
            new MemoryAttemptLimiter({ points, duration }, () => this.warnMemoryCount()),
        );

        this.limiters = createLimiters((rule, { points, duration }) =>
            new RateLimiterRedis({
                storeClient: client,
                keyPrefix: `attempts:${rule}`,
                points,
                duration,
                customIncrTtlLuaScript: attemptScript,
                rejectIfRedisNotReady: true,
                insuranceLimiter: this.memoryLimiters[rule],
            }),
        );
    }

    // Limpa também a memória: ela pode guardar um bloqueio de uma queda anterior do Redis.
    public async clear(attempts: IAttempt[]): Promise<void> {
        await super.clear(attempts);
        await Promise.all(attempts.map(({ rule, key }) => this.memoryLimiters[rule].delete(key)));
    }

    protected async ready(): Promise<void> {
        await this.firstConnection;
    }

    // A biblioteca só recorre à memória quando o Redis está fora ou um comando falha.
    private warnMemoryCount(): void {
        if (Date.now() < this.nextWarning) {
            return;
        }

        this.nextWarning = Date.now() + WARNING_INTERVAL_MS;
        console.warn('Attempt limiter is counting in memory: Redis is unavailable or a command failed');
    }

    // Resolve quando o Redis conecta, falha ou demora: a primeira requisição depois de subir
    // já é contada no Redis, sem ficar pendurada se ele estiver fora.
    private watchConnection(client: Redis): Promise<void> {
        let offline = false;

        return new Promise(resolve => {
            client.on('ready', () => {
                offline = false;
                resolve();
            });

            // Registra só a primeira falha de cada queda, não cada tentativa de reconexão.
            client.on('error', err => {
                if (!offline) {
                    console.error('Attempt limiter Redis error, counting in memory', err.message);
                }
                offline = true;
                resolve();
            });

            setTimeout(resolve, REDIS_TIMEOUT_MS).unref();
        });
    }
}
