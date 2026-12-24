import { QueryRunner } from 'typeorm';

import { AddIsProviderToUsers1798300000000 as Migration } from './migrations/1798300000000-AddIsProviderToUsers';

// Este spec fica fora de migrations/ porque o data-source carrega todos os .ts daquela pasta.
describe('AddIsProviderToUsers', () => {
    const queryRunner = { query: jest.fn(), addColumn: jest.fn(), dropColumn: jest.fn() };

    it('should only add the column, with nobody as a provider', async () => {
        await new Migration().up(queryRunner as unknown as QueryRunner);

        expect(queryRunner.addColumn.mock.calls).toEqual([
            ['users', expect.objectContaining({ name: 'is_provider', type: 'boolean', isNullable: false, default: false })],
        ]);
        expect(queryRunner.query).not.toHaveBeenCalled();
    });

    it('should only remove the column on revert', async () => {
        await new Migration().down(queryRunner as unknown as QueryRunner);

        expect(queryRunner.dropColumn.mock.calls).toEqual([['users', 'is_provider']]);
        expect(queryRunner.query).not.toHaveBeenCalled();
    });
});
