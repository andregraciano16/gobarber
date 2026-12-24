import { QueryRunner, Table, TableColumn, TableIndex } from 'typeorm';

import { AddClosedDaysAndSlotReleased1798200000000 as Migration } from './migrations/1798200000000-AddClosedDaysAndSlotReleased';

// Este spec fica fora de migrations/ porque o data-source carrega todos os .ts daquela pasta.
function fakeQueryRunner({ released = 0, closed = 0 }) {
    const calls: string[] = [];
    const record = (name: string) => (...args: unknown[]) => {
        const target = args[args.length - 1] as string | { name: string };
        calls.push([name, typeof target === 'object' ? target.name : target].join(' '));
        return Promise.resolve();
    };
    const query = jest.fn(async (sql: string) => {
        calls.push(sql.trim().split(/\s/)[0]);
        return sql.includes('"released"') ? [{ released, closed, today: '2026-12-24' }] : undefined;
    });
    const createTable = jest.fn<Promise<void>, [Table]>(record('createTable'));
    const addColumn = jest.fn<Promise<void>, [string, TableColumn]>(record('addColumn'));
    const createIndex = jest.fn<Promise<void>, [string, TableIndex]>(record('createIndex'));
    const queryRunner = {
        query,
        createTable,
        addColumn,
        createIndex,
        dropTable: record('dropTable'),
        dropColumn: record('dropColumn'),
        dropIndex: record('dropIndex'),
    } as unknown as QueryRunner;
    return { calls, query, createTable, addColumn, createIndex, queryRunner };
}

const uniqueIndex = (where: string) =>
    expect.objectContaining({ columnNames: ['provider_id', 'date'], isUnique: true, where });

describe('AddClosedDaysAndSlotReleased', () => {
    it('should create the closed days, lock the appointments, add the column and replace only the index of the provider', async () => {
        const { calls, query, createTable, addColumn, createIndex, queryRunner } = fakeQueryRunner({});

        await new Migration().up(queryRunner);

        expect(query.mock.calls).toEqual([['LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE']]);
        expect(calls).toEqual([
            'createTable closed_days',
            'LOCK',
            'addColumn slot_released',
            'dropIndex UniqueAppointmentProviderDate',
            'createIndex UniqueAppointmentProviderDate',
        ]);
        const [{ columns, uniques, foreignKeys }] = createTable.mock.calls[0];
        expect(columns.find(({ name }) => name === 'day')).toMatchObject({ type: 'date', isNullable: false });
        expect(uniques).toMatchObject([{ columnNames: ['provider_id', 'day'] }]);
        expect(foreignKeys).toMatchObject([
            { columnNames: ['provider_id'], referencedTableName: 'users', onDelete: 'CASCADE' },
        ]);
        expect(addColumn).toHaveBeenCalledWith(
            'appointments',
            expect.objectContaining({ type: 'boolean', isNullable: false, default: false }),
        );
        expect(createIndex).toHaveBeenCalledWith(
            'appointments',
            uniqueIndex('"canceled_at" IS NULL OR ("canceled_by_provider" AND NOT "slot_released")'),
        );
    });

    it.each([
        [
            'released times',
            { released: 3 },
            /Nenhum dado foi alterado\..*há 3 agendamento\(s\).*UPDATE appointments SET canceled_by_provider = false, slot_released = false WHERE slot_released;$/,
        ],
        [
            'closed days',
            { closed: 2 },
            /Nenhum dado foi alterado\..*há 2 dia\(s\) fechado\(s\) de hoje em diante.*DELETE FROM closed_days WHERE day >= '2026-12-24';$/,
        ],
        ['both', { released: 3, closed: 2 }, /há 3 agendamento\(s\).*Além disso, há 2 dia\(s\)/],
    ])('should abort the revert without changing anything when there are %s', async (_, counts, message) => {
        const { calls, query, queryRunner } = fakeQueryRunner(counts);

        await expect(new Migration().down(queryRunner)).rejects.toThrow(message);

        expect(query.mock.calls[0][0]).toBe('LOCK TABLE "closed_days", "appointments" IN ACCESS EXCLUSIVE MODE');
        expect(calls).toEqual(['LOCK', 'SELECT']);
    });

    it('should restore the index and remove the column and the table on revert', async () => {
        const { calls, createIndex, queryRunner } = fakeQueryRunner({});

        await new Migration().down(queryRunner);

        expect(calls).toEqual([
            'LOCK',
            'SELECT',
            'dropIndex UniqueAppointmentProviderDate',
            'createIndex UniqueAppointmentProviderDate',
            'dropColumn slot_released',
            'dropTable closed_days',
        ]);
        expect(createIndex).toHaveBeenCalledWith(
            'appointments',
            uniqueIndex('"canceled_at" IS NULL OR "canceled_by_provider"'),
        );
    });
});
