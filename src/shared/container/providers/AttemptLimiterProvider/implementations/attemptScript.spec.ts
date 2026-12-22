import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import { RateLimiterAbstract, RateLimiterRedis } from 'rate-limiter-flexible';

import MemoryAttemptLimiter from './MemoryAttemptLimiter';
import { FAIL, HIT, RELEASE, RESERVE } from './operations';
import { attemptScript } from './RedisAttemptLimiterProvider';

// Contrato: o script Lua e a memória respondem igual à mesma sequência de operações.
// Só roda com TEST_REDIS_URL apontando para um Redis; apaga apenas as próprias chaves.
const describeWithRedis = process.env.TEST_REDIS_URL ? describe : describe.skip;

type Operation = 'reserve' | 'hit' | 'fail' | 'release' | 'clear';

const LIMIT = { points: 3, duration: 900 };
const BLOCK_DURATION = 60;

describeWithRedis('attemptScript (real Redis)', () => {
    let client: Redis;
    let redis: RateLimiterAbstract;
    let memory: RateLimiterAbstract;
    let keyPrefix: string;
    const keys = new Set<string>();

    const createRedisLimiter = (limit: typeof LIMIT) => new RateLimiterRedis({
        storeClient: client,
        keyPrefix,
        customIncrTtlLuaScript: attemptScript,
        ...limit,
    });

    beforeAll(() => {
        client = new Redis(process.env.TEST_REDIS_URL as string);
        keyPrefix = `attempts-contract:${randomUUID()}`;
        redis = createRedisLimiter(LIMIT);
        memory = new MemoryAttemptLimiter(LIMIT);
    });

    afterAll(async () => {
        await Promise.all([...keys].map(key => client.del(`${keyPrefix}:${key}`)));
        await client.quit();
    });

    const run = async (
        limiter: RateLimiterAbstract,
        key: string,
        operation: Operation,
        blockDuration = BLOCK_DURATION,
    ) => {
        if (operation === 'clear') {
            await limiter.delete(key);
            return { refused: false, consumed: 0, seconds: 0 };
        }

        const [refused, result] = await {
            reserve: () => limiter.consume(key, RESERVE),
            hit: () => limiter.consume(key, HIT),
            fail: () => limiter.penalty(key, FAIL, { customDuration: blockDuration }),
            release: () => limiter.reward(key, RELEASE),
        }[operation]().then(res => [false, res] as const, res => [true, res] as const);

        return {
            refused,
            consumed: result.consumedPoints,
            // Sem contagem não há chave, logo não há tempo restante a comparar.
            seconds: result.consumedPoints === 0 ? 0 : result.msBeforeNext / 1000,
        };
    };

    const compare = async (key: string, operations: Operation[]) => {
        keys.add(key);
        for (const [index, operation] of operations.entries()) {
            const fromRedis = await run(redis, key, operation);
            const fromMemory = await run(memory, key, operation);
            const step = `${index + 1}: ${operations.slice(0, index + 1).join(' ')}`;

            expect({ step, refused: fromRedis.refused, consumed: fromRedis.consumed })
                .toEqual({ step, refused: fromMemory.refused, consumed: fromMemory.consumed });
            // A diferença aceita cobre só o tempo entre as duas chamadas.
            expect(Math.abs(fromRedis.seconds - fromMemory.seconds)).toBeLessThan(5);
            if (await client.exists(`${keyPrefix}:${key}`)) {
                expect(await client.pttl(`${keyPrefix}:${key}`)).toBeGreaterThan(0);
            }
        }
    };

    const fails = (times: number) => Array.from({ length: times }).flatMap((): Operation[] => ['reserve', 'fail']);

    it.each<[string, Operation[]]>([
        ['a block after confirmed failures', [...fails(3), 'reserve', 'reserve', 'hit']],
        ['a limit taken only by reservations', ['reserve', 'reserve', 'reserve', 'reserve', 'release', 'reserve']],
        ['returned reservations', [...fails(2), 'reserve', 'release', 'release', 'release', 'reserve', 'fail', 'reserve']],
        ['a return after the block', [...fails(3), 'release', 'reserve']],
        ['returns without a key', ['release', 'release', ...fails(3), 'reserve']],
        ['a cleared block', [...fails(3), 'clear', 'release', ...fails(3), 'reserve']],
        ['a failure after the key was cleared', ['reserve', 'clear', 'fail', ...fails(2), 'reserve']],
        ['requests without reservation', ['hit', 'hit', 'hit', 'hit']],
    ])('should answer like the memory for %s', async (key, operations) => {
        await compare(key, operations);
    });

    it('should answer like the memory for pseudo-random sequences', async () => {
        const pool: Operation[] = ['reserve', 'reserve', 'reserve', 'fail', 'fail', 'release', 'hit', 'clear'];
        // Gerador com semente fixa: a mesma sequência em toda execução.
        let seed = 42;
        const next = () => {
            seed = (seed * 1103515245 + 12345) % 2147483648;
            return pool[Math.floor((seed / 2147483648) * pool.length)];
        };

        for (let index = 0; index < 40; index += 1) {
            await compare(`random-${index}`, Array.from({ length: 20 }, next));
        }
    // 800 comparações no Redis: passa dos 5 s padrão quando a suíte inteira roda junto.
    }, 30000);

    it('should block from the last failure and let through again when the block ends', async () => {
        const limiter = createRedisLimiter({ points: 2, duration: 30 });
        const key = 'expiration';
        keys.add(key);

        for (const operation of fails(2)) {
            await run(limiter, key, operation, 1);
        }
        await expect(run(limiter, key, 'reserve')).resolves.toMatchObject({ refused: true });
        await new Promise(resolve => setTimeout(resolve, 1200));
        await expect(run(limiter, key, 'reserve')).resolves.toMatchObject({ refused: false, consumed: 1 });
    });
});
