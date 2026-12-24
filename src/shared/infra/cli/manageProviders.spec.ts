import 'reflect-metadata';

import AppDataSource from '@shared/infra/typeorm/data-source';
import { clearCachedLists } from '@shared/container/providers/CacheProvider/implementations/RedisCacheProvider';
import FakeAppointmentsRepository from '@modules/appointments/repositories/fakes/FakeAppointmentsRepository';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import manageProviders from './manageProviders';

let users: FakeUsersRepository;
let appointments: FakeAppointmentsRepository;

jest.mock('@shared/infra/typeorm/data-source', () => ({
    __esModule: true,
    default: {
        isInitialized: false,
        async initialize() { this.isInitialized = true; },
        destroy: jest.fn(async function destroy(this: { isInitialized: boolean }) { this.isInitialized = false; }),
    },
}));
jest.mock('@shared/container/providers/CacheProvider/implementations/RedisCacheProvider', () => ({
    clearCachedLists: jest.fn(),
}));
jest.mock('@modules/users/infra/typeorm/repositories/UserRepository', () => ({
    __esModule: true,
    default: jest.fn(() => users),
}));
jest.mock('@modules/appointments/infra/typeorm/repositories/AppointmentsRepository', () => ({
    __esModule: true,
    default: jest.fn(() => appointments),
}));

describe('manageProviders', () => {
    let log: jest.SpyInstance;
    let error: jest.SpyInstance;

    // O resultado e as linhas escritas em cada saída.
    const run = async (...args: string[]) => {
        log.mockClear();
        error.mockClear();
        const done = await manageProviders(args);
        return { done, out: log.mock.calls.flat(), err: error.mock.calls.flat() };
    };

    beforeEach(async () => {
        log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        users = new FakeUsersRepository();
        appointments = new FakeAppointmentsRepository(users);
        await users.create({ name: 'Zeca', email: 'zeca@example.com', password: 'secret-hash' });
        await users.create({ name: 'Ana\u001b[2J', email: 'ana@example.com', password: 'secret-hash' });
    });

    afterEach(() => {
        log.mockRestore();
        error.mockRestore();
    });

    it('should promote, list and remove, clearing the cache and closing the connection each time', async () => {
        expect(await run('list')).toEqual({ done: true, out: ['Nenhum barbeiro.'], err: [] });
        expect(await run('promote', 'ZECA@Example.com')).toEqual({
            done: true, out: ['Zeca <zeca@example.com> agora é barbeiro.'], err: [],
        });
        expect(await run('promote', 'zeca@example.com')).toEqual({
            done: true, out: ['Zeca <zeca@example.com> já era barbeiro. Nada mudou.'], err: [],
        });
        await run('promote', 'ana@example.com');
        // Em ordem, só nome e e-mail, e sem o comando de terminal que veio no nome.
        expect(await run('list')).toEqual({
            done: true, out: ['Ana [2J <ana@example.com>', 'Zeca <zeca@example.com>'], err: [],
        });
        expect(await run('remove', 'Zeca@example.com')).toEqual({
            done: true, out: ['Zeca <zeca@example.com> deixou de ser barbeiro.'], err: [],
        });
        expect(await run('remove', 'zeca@example.com')).toEqual({
            done: true, out: ['Zeca <zeca@example.com> não era barbeiro. Nada mudou.'], err: [],
        });

        expect(clearCachedLists).toHaveBeenCalledTimes(5);
        expect(clearCachedLists).toHaveBeenCalledWith('providers-list');
        expect(AppDataSource.destroy).toHaveBeenCalledTimes(7);
    });

    it('should refuse to remove who has next active appointments', async () => {
        await run('promote', 'zeca@example.com');
        const [{ id }] = await users.findAllProviders();
        await appointments.create({ providerId: id, userId: 'client', date: new Date(Date.now() + 60_000) });

        const { done, out, err } = await run('remove', 'zeca@example.com');

        expect(done).toBe(false);
        expect(out).toEqual([]);
        expect(err).toEqual([expect.stringMatching(/^Zeca <zeca@example\.com> continua barbeiro: tem 1 agendamento/)]);
        expect(await users.findAllProviders()).toHaveLength(1);
    });

    it.each(['promote', 'remove'])('should fail to %s an email without user', async action => {
        expect(await run(action, 'bia@example.com')).toEqual({
            done: false, out: [], err: ['Nenhum usuário com o e-mail bia@example.com.'],
        });
        expect(AppDataSource.destroy).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['a letter of another alphabet', 'j\u043eao@example.com', 'j\\u{43e}ao@example.com'],
        ['a direction override', 'joao\u202e@example.com', 'joao\\u{202e}@example.com'],
        ['an invisible character', 'jo\u200bao@example.com', 'jo\\u{200b}ao@example.com'],
        ['a terminal command', 'joao\u009b2j\u001b@example.com', 'joao\\u{9b}2j\\u{1b}@example.com'],
        ['a character out of the basic plane', 'joao\u{1f600}@example.com', 'joao\\u{1f600}@example.com'],
        ['a fake escape', 'jo\\u{e3}o@example.com', 'jo\\u{5c}u{e3}o@example.com'],
        ['a space', 'jo ao@example.com', 'jo\\u{20}ao@example.com'],
    ])('should show %s in the email escaped, with a warning, in every message', async (_, email, shown) => {
        const warning = expect.stringMatching(/^Aviso: há e-mail com caracteres incomuns/);
        const missing = `Nenhum usuário com o e-mail ${shown}.`;
        expect(await run('promote', email)).toEqual({ done: false, out: [], err: [missing, warning] });
        await users.create({ name: 'João', email, password: 'secret-hash' });

        for (const [args, out] of [
            [['promote', email], `João <${shown}> agora é barbeiro.`],
            [['promote', email], `João <${shown}> já era barbeiro. Nada mudou.`],
            [['list'], `João <${shown}>`],
            [['remove', email], `João <${shown}> deixou de ser barbeiro.`],
            [['remove', email], `João <${shown}> não era barbeiro. Nada mudou.`],
        ] as [string[], string][]) {
            expect(await run(...args)).toEqual({ done: true, out: [out], err: [warning] });
        }

        await run('promote', email);
        const [{ id }] = await users.findAllProviders();
        await appointments.create({ providerId: id, userId: 'client', date: new Date(Date.now() + 60_000) });
        expect((await run('remove', email)).err).toEqual([
            warning,
            expect.stringContaining(`João <${shown}> continua barbeiro`),
        ]);
    });

    it('should only warn when Redis is down', async () => {
        (clearCachedLists as jest.Mock).mockRejectedValueOnce(new Error('Connection is closed.'));

        const { done, out, err } = await run('promote', 'zeca@example.com');

        expect(done).toBe(true);
        expect(out).toEqual(['Zeca <zeca@example.com> agora é barbeiro.']);
        expect(err).toEqual([expect.stringMatching(/^Aviso: .*Connection is closed\..*até 1 hora/)]);
    });

    it.each([
        [[]], [['promote']], [['remove', '']], [['promote', 'a@example.com', 'b@example.com']], [['list', 'a@example.com']],
        [['other', 'a@example.com']], [['constructor', 'a@example.com']],
    ])('should show how to use it with %j, without connecting', async args => {
        const { done, out, err } = await run(...args);

        expect(done).toBe(false);
        expect(out).toEqual([]);
        expect(err).toEqual([expect.stringMatching(/^Uso:/)]);
        expect(AppDataSource.destroy).not.toHaveBeenCalled();
    });

    it('should close the connection and pass on a database failure', async () => {
        const failure = new Error('database unavailable');
        jest.spyOn(users, 'findByEmail').mockRejectedValueOnce(failure);

        await expect(run('promote', 'zeca@example.com')).rejects.toBe(failure);
        expect(AppDataSource.destroy).toHaveBeenCalledTimes(1);
    });
});
