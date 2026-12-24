import { QueryRunner, TableUnique } from 'typeorm';

import { AddUniqueUserDateToAppointments1797800000000 as Migration } from './migrations/1797800000000-AddUniqueUserDateToAppointments';

// Este spec fica fora de migrations/ porque o data-source carrega todos os .ts daquela pasta.
function fakeQueryRunner({ slots = 0, total = 0 }) {
    const query = jest.fn(async (sql: string) =>
        sql.includes('"duplicates"') ? [{ slots, total }] : undefined,
    );
    const createUniqueConstraint = jest.fn<Promise<void>, [string, TableUnique]>();
    const dropUniqueConstraint = jest.fn();
    const queryRunner = { query, createUniqueConstraint, dropUniqueConstraint } as unknown as QueryRunner;
    return { query, createUniqueConstraint, dropUniqueConstraint, queryRunner };
}

describe('AddUniqueUserDateToAppointments', () => {
    it('should lock and check before creating the constraint on user and date', async () => {
        const { query, createUniqueConstraint, queryRunner } = fakeQueryRunner({});

        await new Migration().up(queryRunner);

        expect(query.mock.calls[0][0]).toBe('LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE');
        expect(query).toHaveBeenCalledTimes(2);
        expect(createUniqueConstraint).toHaveBeenCalledWith(
            'appointments',
            expect.objectContaining({ name: 'UniqueAppointmentUserDate', columnNames: ['user_id', 'date'] }),
        );
    });

    it('should abort without changing anything when a user has repeated appointments', async () => {
        const { query, createUniqueConstraint, queryRunner } = fakeQueryRunner({ slots: 2, total: 4 });

        await expect(new Migration().up(queryRunner)).rejects.toThrow(
            /há 2 horário\(s\).*\(4 agendamentos envolvidos\)\. Nenhum dado foi alterado\./,
        );

        expect(createUniqueConstraint).not.toHaveBeenCalled();
        expect(query).not.toHaveBeenCalledWith(expect.stringMatching(/^\s*(DELETE|UPDATE|ALTER)/));
    });

    it('should drop only the constraint on revert', async () => {
        const { query, dropUniqueConstraint, queryRunner } = fakeQueryRunner({});

        await new Migration().down(queryRunner);

        expect(dropUniqueConstraint).toHaveBeenCalledWith('appointments', 'UniqueAppointmentUserDate');
        expect(query).not.toHaveBeenCalled();
    });
});
