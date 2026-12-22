import { EventEmitter } from 'events';
import Redis from 'ioredis';

import TooManyAttemptsError from '@shared/error/TooManyAttemptsError';
import { IAttempt } from '../models/IAttemptLimiterProvider';
import RedisAttemptLimiterProvider from './RedisAttemptLimiterProvider';

// Cliente falso: responde o que o teste definir. O script Lua em si só roda em um Redis real.
class FakeRedisClient extends EventEmitter {
    public status = 'connecting';

    public defineCommand = jest.fn();

    public rlflxIncr = jest.fn();

    // Como no cliente real sem fila: fora do ar, rejeita na hora.
    public del = jest.fn().mockRejectedValue(new Error('Stream is not writeable'));

    // A biblioteca cria um multi() antes de cada comando, mesmo sem usar.
    public multi = jest.fn();

    public connect(): void {
        this.status = 'ready';
        this.emit('ready');
    }

    public fail(): void {
        this.status = 'reconnecting';
        this.emit('error', new Error('connect ECONNREFUSED'));
    }
}

const byUser: IAttempt = { rule: 'oldPasswordByUser', key: 'user' };
const byIp: IAttempt = { rule: 'passwordByIp', key: 'ip' };
const forgotByIp: IAttempt = { rule: 'forgotByIp', key: 'ip' };

let client: FakeRedisClient;
let provider: RedisAttemptLimiterProvider;
let consoleError: jest.SpyInstance;
let consoleWarn: jest.SpyInstance;

describe('RedisAttemptLimiterProvider', () => {

    beforeEach(() => {
        consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        client = new FakeRedisClient();
        provider = new RedisAttemptLimiterProvider(client as unknown as Redis);
    });

    afterEach(() => {
        consoleError.mockRestore();
        consoleWarn.mockRestore();
    });

    const blockInMemory = async () => {
        await provider.reserve([byUser]);
        for (let index = 0; index < 5; index += 1) {
            await provider.fail([byUser]);
        }
        await expect(provider.reserve([byUser])).rejects.toMatchObject({ statusCode: 429, retryAfter: 900 });
    };

    describe('with Redis', () => {
        beforeEach(() => client.connect());

        it('should send each operation with the numbers of its rule', async () => {
            client.rlflxIncr.mockResolvedValue([1, 900000]);
            client.del.mockResolvedValue(1);

            await provider.reserve([byUser]);
            await provider.fail([byUser]);
            await provider.release([byIp]);
            await provider.hit(forgotByIp);
            await provider.clear([byUser]);

            // Chave, operação, duração do bloqueio, limite e janela.
            expect(client.rlflxIncr.mock.calls.map(([args]) => args)).toEqual([
                ['attempts:oldPasswordByUser:user', '1', '900', '5', '900'],
                ['attempts:oldPasswordByUser:user', '0', '900', '5', '900'],
                ['attempts:passwordByIp:ip', '-1', '900', '30', '900'],
                ['attempts:forgotByIp:ip', '2', '3600', '10', '3600'],
            ]);
            expect(client.del).toHaveBeenCalledWith('attempts:oldPasswordByUser:user');
            expect(consoleWarn).not.toHaveBeenCalled();
        });

        it('should refuse with the remaining time, undoing the previous reservations only', async () => {
            client.rlflxIncr
                .mockResolvedValueOnce([1, 900000])
                .mockResolvedValueOnce([31, 1500])
                .mockResolvedValueOnce([0, 0]);

            const promise = provider.reserve([byUser, byIp, forgotByIp]);

            await expect(promise).rejects.toBeInstanceOf(TooManyAttemptsError);
            await expect(promise).rejects.toMatchObject({ statusCode: 429, retryAfter: 2 });
            expect(client.rlflxIncr.mock.calls.map(([[key, operation]]) => [key, operation])).toEqual([
                ['attempts:oldPasswordByUser:user', '1'],
                ['attempts:passwordByIp:ip', '1'],
                ['attempts:oldPasswordByUser:user', '-1'],
            ]);
        });

        it('should never answer less than 1 second', async () => {
            client.rlflxIncr.mockResolvedValue([6, 0]);

            await expect(provider.reserve([byUser])).rejects.toMatchObject({ retryAfter: 1 });
        });

        it('should count in memory with the same numbers when the commands fail', async () => {
            client.rlflxIncr.mockRejectedValue(new Error('Command timed out'));

            await blockInMemory();
        });

        it('should warn at most once a minute, without the key, when the commands fail', async () => {
            client.rlflxIncr.mockRejectedValue(new Error('Command timed out'));
            const now = jest.spyOn(Date, 'now').mockReturnValue(1000000);

            await provider.reserve([byUser]);
            await provider.fail([byUser]);
            now.mockReturnValue(1000000 + 59999);
            await provider.reserve([byUser]);
            expect(consoleWarn).toHaveBeenCalledTimes(1);
            now.mockReturnValue(1000000 + 60000);
            await provider.release([byUser]);
            now.mockRestore();

            expect(consoleWarn).toHaveBeenCalledTimes(2);
            expect(consoleWarn.mock.calls.flat().join(' ')).not.toContain(byUser.key);
            expect(consoleWarn.mock.calls.flat().join(' ')).not.toContain(byUser.rule);
        });

        it('should also clear the block left in memory by a previous outage', async () => {
            client.rlflxIncr.mockRejectedValue(new Error('Command timed out'));
            client.del.mockResolvedValue(0);
            await blockInMemory();

            await provider.clear([byUser]);

            await expect(provider.reserve([byUser])).resolves.toBeUndefined();
        });
    });

    describe('without Redis', () => {
        it('should wait for the first connection instead of failing', async () => {
            client.rlflxIncr.mockResolvedValue([1, 900000]);

            const promise = provider.reserve([byUser]);
            await new Promise(resolve => setImmediate(resolve));
            expect(client.rlflxIncr).not.toHaveBeenCalled();
            client.connect();

            await expect(promise).resolves.toBeUndefined();
            expect(client.rlflxIncr).toHaveBeenCalledTimes(1);
        });

        it('should not hang when the first connection never answers', async () => {
            await expect(provider.reserve([byUser])).resolves.toBeUndefined();
            expect(client.rlflxIncr).not.toHaveBeenCalled();
        });

        it('should count in memory without calling Redis, logging each outage once', async () => {
            client.fail();
            client.fail();

            await blockInMemory();
            await provider.clear([byUser]);
            await expect(provider.reserve([byUser])).resolves.toBeUndefined();

            expect(client.rlflxIncr).not.toHaveBeenCalled();
            expect(consoleError).toHaveBeenCalledTimes(1);
        });

        it('should not lift a block nor create credit when returning a reservation', async () => {
            client.fail();

            // Devolução sem reserva (chave expirada ou zerada) não vira tentativa extra.
            await provider.release([byUser, byUser]);
            await blockInMemory();
            await provider.release([byUser]);

            await expect(provider.reserve([byUser])).rejects.toMatchObject({ statusCode: 429 });
        });
    });
});
