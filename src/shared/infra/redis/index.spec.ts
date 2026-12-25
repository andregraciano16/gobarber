import Redis from 'ioredis';

import cacheConfig from '@config/cache';
import RedisAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/implementations/RedisAttemptLimiterProvider';
import RedisCacheProvider from '@shared/container/providers/CacheProvider/implementations/RedisCacheProvider';
import { closeRedisClients } from '.';

jest.mock('@config/cache', () => ({
    __esModule: true,
    default: { config: { redis: { host: 'redis.example.com', username: 'user', tls: { rejectUnauthorized: true } } } },
}));
jest.mock('ioredis', () => {
    const { EventEmitter } = jest.requireActual('events');
    return {
        ...jest.requireActual('ioredis'),
        __esModule: true,
        default: jest.fn(() => Object.assign(new EventEmitter(), { defineCommand: jest.fn(), disconnect: jest.fn() })),
    };
});

const created = Redis as unknown as jest.Mock;

describe('Redis clients', () => {
    it('should give every connection the same settings and close them all, but the ones already closed', () => {
        new RedisCacheProvider();
        new RedisAttemptLimiterProvider();

        expect(created).toHaveBeenCalledTimes(2);
        for (const [options] of created.mock.calls) {
            expect(options).toMatchObject(cacheConfig.config.redis);
        }

        const [first, ...others] = created.mock.results.map(({ value }) => value);
        first.emit('end');
        closeRedisClients();

        expect(first.disconnect).not.toHaveBeenCalled();
        for (const client of others) {
            expect(client.disconnect).toHaveBeenCalledTimes(1);
        }
    });
});
