import { QueryRunner, TableColumn, TableIndex } from 'typeorm';

import { AddCanceledByProviderToAppointments1798100000000 as Migration } from './migrations/1798100000000-AddCanceledByProviderToAppointments';

// Este spec fica fora de migrations/ porque o data-source carrega todos os .ts daquela pasta.
function fakeQueryRunner({ total = 0 }) {
    const calls: string[] = [];
    const record = (name: string) => (...args: unknown[]) => {
        const target = args[1] as string | { name: string };
        calls.push([name, typeof target === 'object' ? target.name : target].join(' '));
        return Promise.resolve();
    };
    const query = jest.fn(async (sql: string) => {
        calls.push(sql.split(' ')[0]);
        return sql.includes('"total"') ? [{ total }] : undefined;
    });
    const addColumn = jest.fn<Promise<void>, [string, TableColumn]>(record('addColumn'));
    const createIndex = jest.fn<Promise<void>, [string, TableIndex]>(record('createIndex'));
    const queryRunner = {
        query,
        addColumn,
        createIndex,
        dropColumn: record('dropColumn'),
        dropIndex: record('dropIndex'),
    } as unknown as QueryRunner;
    return { calls, query, addColumn, createIndex, queryRunner };
}

const LOCK = 'LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE';

describe('AddCanceledByProviderToAppointments', () => {
    it('should lock, add the column and replace only the index of the provider', async () => {
        const { calls, query, addColumn, createIndex, queryRunner } = fakeQueryRunner({});

        await new Migration().up(queryRunner);

        expect(query.mock.calls).toEqual([[LOCK]]);
        expect(calls).toEqual([
            'LOCK',
            'addColumn canceled_by_provider',
            'dropIndex UniqueAppointmentProviderDate',
            'createIndex UniqueAppointmentProviderDate',
        ]);
        expect(addColumn).toHaveBeenCalledWith(
            'appointments',
            expect.objectContaining({ type: 'boolean', isNullable: false, default: false }),
        );
        expect(createIndex).toHaveBeenCalledWith(
            'appointments',
            expect.objectContaining({
                columnNames: ['provider_id', 'date'],
                isUnique: true,
                where: '"canceled_at" IS NULL OR "canceled_by_provider"',
            }),
        );
    });

    it('should abort the revert without changing anything when the provider canceled appointments', async () => {
        const { calls, query, queryRunner } = fakeQueryRunner({ total: 3 });

        await expect(new Migration().down(queryRunner)).rejects.toThrow(
            /há 3 agendamento\(s\) cancelado\(s\) por ele.*Nenhum dado foi alterado\..*UPDATE appointments SET canceled_by_provider = false/,
        );

        expect(query.mock.calls[0][0]).toBe(LOCK);
        expect(calls).toEqual(['LOCK', 'SELECT']);
    });

    it('should restore the index on revert when the provider canceled nothing', async () => {
        const { calls, createIndex, queryRunner } = fakeQueryRunner({});

        await new Migration().down(queryRunner);

        expect(calls).toEqual([
            'LOCK',
            'SELECT',
            'dropIndex UniqueAppointmentProviderDate',
            'createIndex UniqueAppointmentProviderDate',
            'dropColumn canceled_by_provider',
        ]);
        expect(createIndex).toHaveBeenCalledWith(
            'appointments',
            expect.objectContaining({
                columnNames: ['provider_id', 'date'],
                isUnique: true,
                where: '"canceled_at" IS NULL',
            }),
        );
    });
});
