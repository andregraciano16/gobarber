import { randomUUID } from 'crypto';
import Redis from 'ioredis';

import RedisCacheProvider from './RedisCacheProvider';

// Só roda com TEST_REDIS_URL apontando para um Redis de testes: conectar já apaga as listas em cache.
// Usa o banco 15 para não encostar no de quem aponta para o Redis de desenvolvimento.
const describeWithRedis = process.env.TEST_REDIS_URL ? describe : describe.skip;

describeWithRedis('RedisCacheProvider (real Redis)', () => {
    const id = randomUUID();
    const agenda = `provider-appointments:v2:America/Sao_Paulo:${id}:2020-5-20` as const;
    const probe = `providers-list:public:${id}-probe` as const;
    const attempts = `attempts:contract:${id}`;
    const users = Array.from({ length: 1500 }, (_, index) => `providers-list:public:${id}-${index}` as const);
    let admin: Redis;
    let client: Redis;
    let cache: RedisCacheProvider;

    const unblock = () => admin.del(
        `cache-invalidated:${agenda}`,
        'cache-invalidated:provider-appointments',
        'cache-invalidated:providers-list',
    );

    const connect = () => new Redis(process.env.TEST_REDIS_URL as string, { db: 15 });

    beforeAll(async () => {
        admin = connect();
        // Sem validade, como as gravadas por versões antigas.
        await admin.mset(Object.fromEntries([agenda, attempts, ...users].map(key => [key, '["old"]'])));
        client = connect();
        cache = new RedisCacheProvider(client);
        // O cache só guarda e devolve depois de terminar a limpeza.
        while (await cache.recover(probe) === null) {
            await new Promise(resolve => setTimeout(resolve, 20));
            await unblock();
            await cache.save(probe, []);
        }
    });

    afterAll(async () => {
        await admin.del(agenda, probe, attempts, ...users);
        await unblock();
        // Encerrar de propósito não é uma queda a registrar.
        client.removeAllListeners('close');
        await Promise.all([admin.quit(), client.quit()]);
    });

    it('should delete every old list on the first connection, and nothing else', async () => {
        expect(await admin.exists(agenda, ...users)).toBe(0);
        expect(await admin.get(attempts)).toBe('["old"]');
    });

    it('should save for one hour, but not right after an invalidation nor over another list', async () => {
        await cache.invalidatePrefix('provider-appointments');
        await cache.save(agenda, ['old']);
        expect(await cache.recover(agenda)).toBeNull();
        const markTtl = await admin.ttl('cache-invalidated:provider-appointments');
        expect(markTtl).toBeGreaterThan(0);
        expect(markTtl).toBeLessThanOrEqual(10);

        await unblock();
        await cache.save(agenda, ['new']);
        await cache.save(agenda, ['old']);
        expect(await cache.recover(agenda)).toEqual(['new']);
        const ttl = await admin.ttl(agenda);
        expect(ttl).toBeGreaterThan(3590);
        expect(ttl).toBeLessThanOrEqual(3600);

        await cache.invalidate(agenda);
        await cache.save(agenda, ['old']);
        expect(await cache.recover(agenda)).toBeNull();
    });
});
