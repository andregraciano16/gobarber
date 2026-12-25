import dns, { LookupAddress, LookupOptions } from 'dns';
import { AddressInfo, createServer, Server, Socket } from 'net';
import { RedisOptions } from 'ioredis';

import { closeRedisClients, createRedisClient } from '.';

jest.mock('@config/cache', () => ({ __esModule: true, default: { config: { redis: { host: 'redis.test' } } } }));

type Answer = (err: Error | null, addresses?: LookupAddress[]) => void;

async function waitFor(condition: () => boolean): Promise<void> {
    while (!condition()) {
        await new Promise(resolve => setTimeout(resolve, 5));
    }
}

const ipv4 = { address: '127.0.0.1', family: 4 };

describe('Shared lookup of the Redis name', () => {
    // As buscas ainda sem resposta.
    let pending: Answer[];
    let lookup: jest.SpyInstance;
    let server: Server;
    let received: Promise<Buffer>;
    let sockets: Socket[];

    beforeEach(async () => {
        pending = [];
        sockets = [];

        server = createServer();
        received = new Promise(resolve => {
            server.on('connection', socket => {
                sockets.push(socket);
                socket.on('error', () => undefined);
                socket.once('data', resolve);
            });
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));

        // Depois do listen, que também usa o dns.lookup.
        lookup = jest.spyOn(dns, 'lookup').mockImplementation(((_: string, { all }: LookupOptions, callback: (...args: unknown[]) => void) => {
            pending.push((err, addresses = []) =>
                all ? callback(err, addresses) : callback(err, addresses[0]?.address, addresses[0]?.family),
            );
        }) as unknown as typeof dns.lookup);
    });

    afterEach(async () => {
        closeRedisClients();
        pending.splice(0).forEach(answer => answer(new Error('test finished')));
        sockets.forEach(socket => socket.destroy());
        await new Promise(resolve => server.close(resolve));
        lookup.mockRestore();
    });

    const reply = async (...answer: Parameters<Answer>) => {
        await waitFor(() => pending.length > 0);
        pending.splice(0).forEach(callback => callback(...answer));
    };

    const createClient = (options: RedisOptions = {}) => {
        const client = createRedisClient({
            port: (server.address() as AddressInfo).port,
            connectTimeout: 20,
            retryStrategy: () => 10,
            disconnectTimeout: 10,
            ...options,
        });
        const reconnecting = jest.fn();
        client.on('error', () => undefined);
        client.on('reconnecting', reconnecting);
        return { client, reconnecting };
    };

    it('should keep one search at a time while the name does not answer, for all clients and reconnections', async () => {
        const clients = [createClient(), createClient()];
        await waitFor(() => clients.every(({ reconnecting }) => reconnecting.mock.calls.length >= 5));

        expect(lookup).toHaveBeenCalledTimes(1);
    });

    it('should search again after a failure and connect when the name is back', async () => {
        const { client } = createClient({ connectTimeout: 1000 });
        const connected = new Promise(resolve => client.once('connect', resolve));

        await reply(Object.assign(new Error('try again'), { code: 'EAI_AGAIN' }));
        await reply(null, [ipv4]);

        await connected;
        expect(lookup).toHaveBeenCalledTimes(2);
    });

    it('should try every address of the name, IPv6 and IPv4', async () => {
        const { client } = createClient({ connectTimeout: 5000 });
        const connected = new Promise(resolve => client.once('connect', resolve));

        await reply(null, [{ address: '::1', family: 6 }, ipv4]);

        await connected;
    });

    it('should respect the address family of the settings', async () => {
        const { client } = createClient({ connectTimeout: 5000, family: 4 });
        const connected = new Promise(resolve => client.once('connect', resolve));

        await reply(null, [ipv4]);
        expect(lookup).toHaveBeenCalledWith('redis.test', expect.objectContaining({ family: 4 }), expect.any(Function));

        await connected;
    });

    it('should use the shared search with TLS too, sending the server name', async () => {
        createClient({ connectTimeout: 5000, tls: { rejectUnauthorized: true, servername: 'redis.test' } });
        createClient({ connectTimeout: 5000, tls: { rejectUnauthorized: true, servername: 'redis.test' } });

        await reply(null, [ipv4]);
        expect(lookup).toHaveBeenCalledTimes(1);

        const hello = await received;
        expect(hello[0]).toBe(0x16);
        expect(hello.includes('redis.test')).toBe(true);
    });
});
