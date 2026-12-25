import { isIP } from 'net';
import { RedisOptions } from 'ioredis';

import { parseFlag } from './parsers/flag';

interface ICacheConfig {
    driver: 'redis';
    config: {
        redis: RedisOptions;
    };
}

const host = process.env.REDIS_HOST;

export default {
   driver: 'redis',

   config: {
        redis: {
            host,
            port: Number(process.env.REDIS_PORT || 6379),
            username: process.env.REDIS_USER || undefined,
            password: process.env.REDIS_PASS || undefined,
            // Explícito para que NODE_TLS_REJECT_UNAUTHORIZED=0 não enfraqueça a conexão. O servername é o SNI, que o
            // ioredis não envia sozinho; não pode ser um IP.
            tls: parseFlag('REDIS_TLS', process.env.REDIS_TLS)
                ? { rejectUnauthorized: true, servername: host && !isIP(host) ? host : undefined }
                : undefined,
        },
   },
} as ICacheConfig;
