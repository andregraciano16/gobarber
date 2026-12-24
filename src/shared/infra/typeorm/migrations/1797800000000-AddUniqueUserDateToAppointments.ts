import { MigrationInterface, QueryRunner, TableUnique } from 'typeorm';

export class AddUniqueUserDateToAppointments1797800000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        // Bloqueia escritas até o fim da transação: nenhum repetido entra entre a verificação e a criação.
        // Já no modo exigido pelo ADD CONSTRAINT, para não haver promoção de lock (risco de deadlock).
        await queryRunner.query('LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE');

        // user_id NULL (cliente excluído) fica de fora: o Postgres não considera NULLs iguais em restrições únicas.
        const [{ slots, total }] = await queryRunner.query(`
            SELECT COUNT(*)::int AS "slots", COALESCE(SUM("quantity"), 0)::int AS "total"
            FROM (
                SELECT COUNT(*) AS "quantity"
                FROM "appointments"
                WHERE "user_id" IS NOT NULL
                GROUP BY "user_id", "date"
                HAVING COUNT(*) > 1
            ) AS "duplicates"
        `);

        if (slots > 0) {
            throw new Error(
                `Não é possível criar a restrição única de agendamentos por cliente: há ${slots} horário(s) com mais de ` +
                    `um agendamento do mesmo cliente (${total} agendamentos envolvidos). Nenhum dado foi alterado. ` +
                    'Resolva os repetidos e rode a migration novamente. Para localizá-los: ' +
                    'SELECT user_id, date, COUNT(*), array_agg(id ORDER BY created_at) AS ids FROM appointments ' +
                    'WHERE user_id IS NOT NULL GROUP BY user_id, date HAVING COUNT(*) > 1 ORDER BY date;',
            );
        }

        await queryRunner.createUniqueConstraint(
            'appointments',
            new TableUnique({
                name: 'UniqueAppointmentUserDate',
                columnNames: ['user_id', 'date'],
            }),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.dropUniqueConstraint('appointments', 'UniqueAppointmentUserDate');
    }
}
