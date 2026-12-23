import { randomUUID } from 'crypto';
import net, { AddressInfo, Socket } from 'net';
import Redis from 'ioredis';

import RedisCacheProvider from './RedisCacheProvider';

// Duas instâncias no mesmo Redis real; uma delas passa por um proxy que é derrubado.
// Só roda com TEST_REDIS_URL (Redis de testes: conectar apaga as listas do banco 14).
// Banco separado do redisCacheContract (15): em paralelo, um apagaria as listas do outro.
const DB = 14;
const describeWithRedis = process.env.TEST_REDIS_URL ? describe : describe.skip;

describeWithRedis('RedisCacheProvider outage of one instance (real Redis)', () => {
    const key = `providers-list:public:${randomUUID()}` as const;
    const marks = [`cache-invalidated:${key}`, 'cache-invalidated:providers-list', 'cache-invalidated:provider-appointments'];
    const sockets = new Set<Socket>();
    let down = false;
    let proxy: net.Server;
    let admin: Redis;
    let clients: Redis[];

    const until = async (condition: () => Promise<boolean>) => {
        for (let attempt = 0; attempt < 200; attempt += 1) {
            if (await condition()) {
                return;
            }
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        throw new Error('condition not reached');
    };

    const usable = (cache: RedisCacheProvider) => until(async () => {
        await admin.del(...marks);
        await cache.save(key, ['probe']);
        return (await cache.recover(key)) !== null;
    });

    beforeAll(async () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        const url = new URL(process.env.TEST_REDIS_URL as string);
        proxy = net.createServer(socket => {
            if (down) {
                socket.destroy();
                return;
            }
            const upstream = net.connect(Number(url.port || 6379), url.hostname);
            sockets.add(socket);
            socket.pipe(upstream).pipe(socket);
            const end = () => {
                socket.destroy();
                upstream.destroy();
            };
            socket.on('error', end).on('close', end);
            upstream.on('error', end).on('close', end);
        });
        await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
        admin = new Redis(url.toString(), { db: DB });
        clients = [
            new Redis(url.toString(), { db: DB }),
            new Redis({
                host: '127.0.0.1',
                port: (proxy.address() as AddressInfo).port,
                password: url.password || undefined,
                db: DB,
                enableOfflineQueue: false,
                maxRetriesPerRequest: 0,
                retryStrategy: () => 20,
                // Conexão que cai no aperto de mão deixa um temporizador deste tamanho (padrão: 2 s).
                disconnectTimeout: 100,
            }),
        ];
    });

    afterAll(async () => {
        await admin.del(key, ...marks);
        await Promise.all(clients.map(client => {
            client.removeAllListeners('close');
            return client.quit();
        }));
        await admin.quit();
        await new Promise(resolve => proxy.close(resolve));
        jest.restoreAllMocks();
    });

    it('should delete what the other instance kept, once the disconnected one is back', async () => {
        const [healthy, cut] = clients.map(client => new RedisCacheProvider(client));
        await usable(healthy);
        await usable(cut);
        await admin.del(key, ...marks);
        await healthy.save(key, ['old']);

        down = true;
        sockets.forEach(socket => socket.destroy());
        await until(async () => clients[1].status !== 'ready');
        await cut.invalidatePrefix('providers-list');

        expect(await cut.recover(key)).toBeNull();
        // Limite documentado: a outra instância ainda não sabe da mudança.
        expect(await healthy.recover(key)).toEqual(['old']);

        down = false;
        await until(async () => (await admin.exists(key)) === 0);
        await healthy.save(key, ['old']);
        expect(await healthy.recover(key)).toBeNull();
    });
});
