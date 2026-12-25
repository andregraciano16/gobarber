import Redis, { RedisOptions } from 'ioredis';

import cacheConfig from '@config/cache';
import SharedLookupConnector from './sharedLookupConnector';

const clients = new Set<Redis>();

// Toda conexão com o Redis nasce aqui: a configuração (TLS, usuário) é uma só e o encerramento da API fecha todas.
export function createRedisClient(options: RedisOptions): Redis {
    const client = new Redis({ Connector: SharedLookupConnector, ...cacheConfig.config.redis, ...options });
    clients.add(client);
    client.once('end', () => clients.delete(client));
    return client;
}

// Sem esperar respostas: chame quando nada mais usar o Redis. Também interrompe as tentativas de reconexão.
export function closeRedisClients(): void {
    clients.forEach(client => client.disconnect());
}
