import { QueryRunner, TableColumn, TableIndex, TableUnique } from 'typeorm';

import { AddCanceledAtToAppointments1797900000000 as Migration } from './migrations/1797900000000-AddCanceledAtToAppointments';

// Este spec fica fora de migrations/ porque o data-source carrega todos os .ts daquela pasta.
function fakeQueryRunner({ total = 0 }) {
    const calls: string[] = [];
    const record = (name: string) => (...args: unknown[]) => {
        const target = args[1] as string | { name: string } | undefined;
        calls.push([name, typeof target === 'object' ? target.name : target].join(' '));
        return Promise.resolve();
    };
    const query = jest.fn(async (sql: string) => {
        calls.push(sql.split(' ')[0]);
        return sql.includes('"total"') ? [{ total }] : undefined;
    });
    const addColumn = jest.fn<Promise<void>, [string, TableColumn]>(record('addColumn'));
    const createIndex = jest.fn<Promise<void>, [string, TableIndex]>(record('createIndex'));
    const createUniqueConstraint = jest.fn<Promise<void>, [string, TableUnique]>(record('createUnique'));
    const queryRunner = {
        query,
        addColumn,
        createIndex,
        createUniqueConstraint,
        dropColumn: record('dropColumn'),
        dropIndex: record('dropIndex'),
        dropUniqueConstraint: record('dropUnique'),
    } as unknown as QueryRunner;
    return { calls, query, addColumn, createIndex, createUniqueConstraint, queryRunner };
}

const LOCK = 'LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE';

describe('AddCanceledAtToAppointments', () => {
    it('should lock and replace each constraint by a partial unique index with the same name', async () => {
        const { calls, query, addColumn, createIndex, queryRunner } = fakeQueryRunner({});

        await new Migration().up(queryRunner);

        expect(query.mock.calls).toEqual([[LOCK]]);
        expect(calls).toEqual([
            'LOCK',
            'addColumn canceled_at',
            'dropUnique UniqueAppointmentProviderDate',
            'createIndex UniqueAppointmentProviderDate',
            'dropUnique UniqueAppointmentUserDate',
            'createIndex UniqueAppointmentUserDate',
            'createIndex AppointmentProviderDate',
        ]);
        expect(addColumn).toHaveBeenCalledWith(
            'appointments',
            expect.objectContaining({ type: 'timestamp with time zone', isNullable: true }),
        );
        expect(createIndex.mock.calls.map(([table, index]) => [table, index.columnNames, index.isUnique, index.where])).toEqual([
            ['appointments', ['provider_id', 'date'], true, '"canceled_at" IS NULL'],
            ['appointments', ['user_id', 'date'], true, '"canceled_at" IS NULL'],
            ['appointments', ['provider_id', 'date'], false, ''],
        ]);
    });

    it('should abort the revert without changing anything when there are canceled appointments', async () => {
        const { calls, query, queryRunner } = fakeQueryRunner({ total: 3 });

        await expect(new Migration().down(queryRunner)).rejects.toThrow(
            /há 3 agendamento\(s\) cancelado\(s\).*Nenhum dado foi alterado\..*DELETE FROM appointments WHERE canceled_at IS NOT NULL;/,
        );

        expect(query.mock.calls[0][0]).toBe(LOCK);
        expect(calls).toEqual(['LOCK', 'SELECT']);
    });

    it('should restore the constraints on revert when nothing was canceled', async () => {
        const { calls, createUniqueConstraint, queryRunner } = fakeQueryRunner({});

        await new Migration().down(queryRunner);

        expect(calls).toEqual([
            'LOCK',
            'SELECT',
            'dropIndex AppointmentProviderDate',
            'dropIndex UniqueAppointmentProviderDate',
            'createUnique UniqueAppointmentProviderDate',
            'dropIndex UniqueAppointmentUserDate',
            'createUnique UniqueAppointmentUserDate',
            'dropColumn canceled_at',
        ]);
        expect(createUniqueConstraint.mock.calls.map(([, unique]) => unique.columnNames)).toEqual([
            ['provider_id', 'date'],
            ['user_id', 'date'],
        ]);
    });
});
