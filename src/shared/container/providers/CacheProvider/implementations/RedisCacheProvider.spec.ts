import FakeRedisClient from '../fakes/FakeRedisClient';
import { ListKey } from '../models/ICacheProvider';
import RedisCacheProvider, { clearCachedLists } from './RedisCacheProvider';

const agenda = 'provider-appointments:v2:America/Sao_Paulo:provider:2020-5-20' as const;
const providers = 'providers-list:public:user';

const HOUR_MS = 60 * 60 * 1000;
const INVALIDATION_MS = 10 * 1000;

let client: FakeRedisClient;
let cache: RedisCacheProvider;
let consoleError: jest.SpyInstance;
let consoleLog: jest.SpyInstance;

const settle = () => jest.advanceTimersByTimeAsync(0);

// Lista gravada por fora: como a que ficou no Redis antes da queda.
const store = (key: string, value: unknown) =>
    client.data.set(key, { value: JSON.stringify(value), expiresAt: Infinity });

// Tempo que a operação levou, no relógio falso.
const elapsed = async (operation: () => Promise<unknown>) => {
    const start = Date.now();
    let end: number | undefined;
    operation().then(() => { end = Date.now(); });

    while (end === undefined) {
        await jest.advanceTimersByTimeAsync(10);
        if (Date.now() - start > 60 * 1000) {
            throw new Error('The operation did not finish');
        }
    }
    return end - start;
};

describe('RedisCacheProvider', () => {

    beforeEach(() => {
        jest.useFakeTimers();
        consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        consoleLog = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        client = new FakeRedisClient();
        cache = new RedisCacheProvider(client.asRedis());
    });

    afterEach(() => {
        jest.useRealTimers();
        consoleError.mockRestore();
        consoleLog.mockRestore();
    });

    const connect = async () => {
        client.connect();
        await settle();
        await jest.advanceTimersByTimeAsync(INVALIDATION_MS);
    };

    it('should clear the lists of a prefix from a command, disconnect and reject when Redis is down', async () => {
        await connect();
        await cache.save(providers, []);
        await cache.save(agenda, []);
        const command = new FakeRedisClient(client.data);

        await clearCachedLists('providers-list', command.asRedis());

        expect(command.status).not.toBe('ready');
        // Lida do banco antes da mudança, a lista também não é gravada depois.
        await cache.save(providers, []);
        expect(await cache.recover(providers)).toBeNull();
        expect(await cache.recover(agenda)).toEqual([]);

        const offline = new FakeRedisClient(client.data);
        offline.connect = () => undefined;
        await expect(clearCachedLists('providers-list', offline.asRedis())).rejects.toThrow('Stream is not writeable');
        expect(consoleError).not.toHaveBeenCalled();
    });

    describe('with Redis', () => {
        beforeEach(connect);

        it('should keep each list for one hour', async () => {
            await cache.save(agenda, [{ id: 1 }]);

            await jest.advanceTimersByTimeAsync(HOUR_MS - 1);
            expect(await cache.recover(agenda)).toEqual([{ id: 1 }]);
            await jest.advanceTimersByTimeAsync(1);
            expect(await cache.recover(agenda)).toBeNull();
        });

        it('should invalidate one list or all the lists of a prefix, and nothing else', async () => {
            const users = ['a', 'b', 'c', 'd', 'e'].map(id => `providers-list:public:${id}` as const);
            store('providers-list-other:public:a', []);
            for (const key of [agenda, `${agenda}0` as const, ...users]) {
                await cache.save(key, []);
            }

            await cache.invalidate(agenda);
            expect(await cache.recover(agenda)).toBeNull();
            expect(await cache.recover(`${agenda}0`)).toEqual([]);

            await cache.invalidatePrefix('providers-list');
            expect(await Promise.all(users.map(key => cache.recover(key)))).toEqual(users.map(() => null));
            expect(await cache.recover(`${agenda}0`)).toEqual([]);
            expect(await cache.recover('providers-list-other:public:a' as ListKey)).toEqual([]);
        });

        it('should treat invalid JSON as absent and save over it later', async () => {
            client.data.set(agenda, { value: '[{"id":', expiresAt: Infinity });

            expect(await cache.recover(agenda)).toBeNull();
            await jest.advanceTimersByTimeAsync(INVALIDATION_MS);
            await cache.save(agenda, []);
            expect(await cache.recover(agenda)).toEqual([]);
            expect(consoleError).not.toHaveBeenCalled();
        });

        it.each([
            ['the list', () => cache.invalidate(providers)],
            ['the prefix', () => cache.invalidatePrefix('providers-list')],
        ])('should not save a list read before the invalidation of %s', async (_, invalidate) => {
            await invalidate();

            await cache.save(providers, ['old']);
            expect(await cache.recover(providers)).toBeNull();

            await jest.advanceTimersByTimeAsync(INVALIDATION_MS);
            await cache.save(providers, ['new']);
            expect(await cache.recover(providers)).toEqual(['new']);
        });

        it('should not replace a newer list with one read before it', async () => {
            await cache.save(providers, ['new']);
            await cache.save(providers, ['old']);

            expect(await cache.recover(providers)).toEqual(['new']);
        });
    });

    describe('without Redis', () => {
        it('should answer at once, without failing, before the first connection and while it is down', async () => {
            const useAll = async () => {
                await cache.save(providers, []);
                expect(await cache.recover(providers)).toBeNull();
                await cache.invalidate(providers);
                await cache.invalidatePrefix('providers-list');
            };

            expect(await elapsed(useAll)).toBeLessThanOrEqual(10);
            client.failToReconnect();
            expect(await elapsed(useAll)).toBeLessThanOrEqual(10);
            await connect();
            client.disconnect();
            expect(await elapsed(useAll)).toBeLessThanOrEqual(10);
        });

        it('should wait only once when Redis stops answering, then answer at once', async () => {
            await connect();
            client.hang();

            // Em paralelo, como as requisições que chegam juntas no começo da queda.
            const waits = await Promise.all([
                elapsed(async () => {
                    expect(await cache.recover(providers)).toBeNull();
                    await cache.save(providers, []);
                }),
                elapsed(async () => {
                    await cache.invalidatePrefix('providers-list');
                    await cache.invalidatePrefix('provider-appointments');
                }),
                elapsed(() => cache.invalidate(agenda)),
            ]);

            waits.forEach(wait => expect(wait).toBeLessThanOrEqual(520));
            expect(await elapsed(() => cache.recover(providers))).toBeLessThanOrEqual(10);
            expect(await elapsed(() => cache.invalidate(agenda))).toBeLessThanOrEqual(10);
        });

        it('should limit the whole operation, not each command', async () => {
            await connect();
            const slow = <T>(value: T) => () => new Promise<T>(resolve => setTimeout(resolve, 300, value));
            jest.spyOn(client, 'set').mockImplementation(slow('OK' as const));
            jest.spyOn(client, 'del').mockImplementation(slow(1));

            expect(await elapsed(() => cache.invalidate(agenda))).toBeLessThanOrEqual(520);
        });

        it.each([
            ['the connection', async (err: Error) => { client.emit('error', err); }],
            ['an operation', async (err: Error) => {
                jest.spyOn(client, 'get').mockRejectedValueOnce(err);
                await cache.recover(providers);
            }],
        ])('should log the code when the error of %s has no message', async (_, fail) => {
            await connect();

            await fail(Object.assign(new Error(), { code: 'ECONNREFUSED' }));

            expect(consoleError).toHaveBeenCalledWith(expect.any(String), 'ECONNREFUSED');
        });

        it('should log one warning and one recovery for each outage, without the keys', async () => {
            await connect();
            expect(consoleError).not.toHaveBeenCalled();
            expect(consoleLog).not.toHaveBeenCalled();

            for (let outage = 1; outage <= 2; outage += 1) {
                client.disconnect();
                for (let attempt = 0; attempt < 5; attempt += 1) {
                    client.failToReconnect();
                    await cache.invalidate(agenda);
                }
                expect(consoleError).toHaveBeenCalledTimes(outage);
                await connect();
                expect(consoleLog).toHaveBeenCalledTimes(outage);
            }

            client.hang();
            await elapsed(() => cache.invalidate(agenda));
            await jest.advanceTimersByTimeAsync(5000);
            expect(consoleError).toHaveBeenCalledTimes(3);
            expect(JSON.stringify([...consoleError.mock.calls, ...consoleLog.mock.calls]))
                .not.toMatch(/provider-appointments|providers-list/);
        });
    });

    describe('when Redis comes back', () => {
        const storeOldLists = () => {
            store(agenda, ['old']);
            store('provider-appointments:public:provider:2020-5-20', ['old']);
            store(providers, ['old']);
            store('attempts:signupByIp:ip', 1);
            store('other', 1);
        };

        const expectOnlyOldListsDeleted = async () => {
            expect(await cache.recover(agenda)).toBeNull();
            expect(await cache.recover(providers)).toBeNull();
            expect([...client.data.keys()].filter(key => !key.startsWith('cache-invalidated:')))
                .toEqual(['attempts:signupByIp:ip', 'other']);
        };

        const expectWorking = async () => {
            await jest.advanceTimersByTimeAsync(INVALIDATION_MS);
            await cache.save(agenda, ['new']);
            expect(await cache.recover(agenda)).toEqual(['new']);
        };

        it('should delete the lists left by a previous process on the first connection', async () => {
            storeOldLists();
            expect(await cache.recover(agenda)).toBeNull();

            client.connect();
            // Conectado, mas ainda limpando.
            expect(await cache.recover(agenda)).toBeNull();
            await settle();

            await expectOnlyOldListsDeleted();
            await expectWorking();
        });

        it('should delete the lists after losing the connection', async () => {
            await connect();
            storeOldLists();
            client.disconnect();
            await cache.invalidate(agenda);
            client.connect();
            await settle();

            await expectOnlyOldListsDeleted();
            await expectWorking();
        });

        it('should delete the lists after a timeout with the connection up, trying until it works', async () => {
            await connect();
            storeOldLists();
            client.hang();
            await elapsed(() => cache.invalidate(agenda));
            await jest.advanceTimersByTimeAsync(5000);
            expect(client.data.has(agenda)).toBe(true);

            // Responde de novo sem executar o que ficou para trás: só a nova tentativa resolve.
            const scan = jest.spyOn(client, 'scan').mockRejectedValueOnce(new Error('LOADING'));
            jest.spyOn(client, 'runDelayed').mockImplementation(() => undefined);
            client.resume();
            expect(await cache.recover(agenda)).toBeNull();
            await jest.advanceTimersByTimeAsync(1500);
            expect(scan).toHaveBeenCalled();
            expect(await cache.recover(agenda)).toBeNull();
            expect(client.data.has(agenda)).toBe(true);

            await jest.advanceTimersByTimeAsync(1500);
            await expectOnlyOldListsDeleted();
            await expectWorking();
        });

        it('should not keep a list whose save reaches Redis after the timeout', async () => {
            await connect();
            client.hang();
            await elapsed(() => cache.save(agenda, ['old']));
            await cache.invalidate(agenda);

            // Pior ordem: o comando atrasado só é executado depois da limpeza.
            const runDelayed = jest.spyOn(client, 'runDelayed').mockImplementation(() => undefined);
            client.resume();
            await jest.advanceTimersByTimeAsync(2000);
            runDelayed.mockRestore();
            client.runDelayed();

            expect(await cache.recover(agenda)).toBeNull();
            expect(client.data.has(agenda)).toBe(false);
        });

        it('should clean again when an invalidation is skipped during the cleaning', async () => {
            let finishScan: () => void = () => undefined;
            const scan = jest.spyOn(client, 'scan').mockImplementationOnce(() => new Promise(resolve => {
                finishScan = () => resolve(['0', []]);
            }));
            client.connect();
            await settle();

            await cache.invalidate(agenda);
            finishScan();
            await settle();

            expect(scan.mock.calls.map(([, , pattern]) => pattern)).toEqual([
                'providers-list:*',
                'provider-appointments:*',
                'providers-list:*',
                'provider-appointments:*',
            ]);
        });
    });

    describe('with another instance of the API', () => {
        let otherClient: FakeRedisClient;
        let other: RedisCacheProvider;

        beforeEach(async () => {
            otherClient = new FakeRedisClient(client.data);
            other = new RedisCacheProvider(otherClient.asRedis());
            otherClient.connect();
            await connect();
        });

        it('should delete the list of the other when the connection comes back', async () => {
            await other.save(agenda, ['old']);
            client.disconnect();
            await cache.invalidate(agenda);
            // Limite conhecido: a outra não sabe da mudança até esta reconectar.
            expect(await other.recover(agenda)).toEqual(['old']);

            client.connect();
            await settle();
            expect(await other.recover(agenda)).toBeNull();

            // Lida do banco pela outra antes da mudança e gravada só agora.
            await other.save(agenda, ['old']);
            expect(await other.recover(agenda)).toBeNull();
        });

        it('should not save a list that the other read before the invalidation', async () => {
            await cache.invalidate(agenda);
            await other.save(agenda, ['old']);
            expect(await cache.recover(agenda)).toBeNull();
        });
    });
});
