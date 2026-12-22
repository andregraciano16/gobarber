import bcrypt from 'bcryptjs';
import BCryptHashProvider from './BCryptHashProvider';

jest.mock('bcryptjs', () => ({ hash: jest.fn(), compare: jest.fn() }));

const hash = bcrypt.hash as unknown as jest.Mock;
const compare = bcrypt.compare as unknown as jest.Mock;

const flush = () => new Promise(resolve => setImmediate(resolve));

describe('BCryptHashProvider', () => {
    it('should run at most 4 operations at a time, in order, freeing the place also on errors', async () => {
        const pending: { resolve: (value: unknown) => void; reject: (err: Error) => void }[] = [];
        const control = () => new Promise((resolve, reject) => { pending.push({ resolve, reject }); });
        hash.mockImplementation(control);
        compare.mockImplementation(control);
        const provider = new BCryptHashProvider();

        const results = Array.from({ length: 10 }, (_, index) => (index % 2
            ? provider.compareHash(String(index), 'hash')
            : provider.generateHash(String(index))));
        const settled = Promise.allSettled(results);

        await flush();
        expect(pending).toHaveLength(4);

        pending[0].resolve('done');
        pending[1].reject(new Error('Illegal arguments'));
        await flush();
        expect(pending).toHaveLength(6);

        // Uma chamada nova não fura a fila.
        const last = provider.generateHash('last');
        for (let index = 2; index < 11; index += 1) {
            pending[index].resolve('done');
            await flush();
            expect(pending).toHaveLength(Math.min(index + 5, 11));
        }

        expect((await settled).filter(({ status }) => status === 'rejected')).toHaveLength(1);
        await expect(last).resolves.toBe('done');
        expect(hash).toHaveBeenLastCalledWith('last', 8);

        // Com a fila vazia, as 4 vagas voltam a ficar livres.
        const again = Array.from({ length: 5 }, () => provider.generateHash('again'));
        await flush();
        expect(pending).toHaveLength(15);
        pending.slice(11).forEach(({ resolve }) => resolve('done'));
        await flush();
        pending[15].resolve('done');
        await Promise.all(again);
    });
});
