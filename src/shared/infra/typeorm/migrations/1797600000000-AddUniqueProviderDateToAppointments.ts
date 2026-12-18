import { MigrationInterface, QueryRunner, TableUnique } from 'typeorm';

export class AddUniqueProviderDateToAppointments1797600000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        // Bloqueia escritas até o fim da transação: nenhum duplicado entra entre a verificação e a criação.
        // Já no modo exigido pelo ADD CONSTRAINT, para não haver promoção de lock (risco de deadlock).
        await queryRunner.query('LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE');

        // provider_id NULL fica de fora: o Postgres não considera NULLs iguais em restrições únicas.
        const [{ slots, total }] = await queryRunner.query(`
            SELECT COUNT(*)::int AS "slots", COALESCE(SUM("quantity"), 0)::int AS "total"
            FROM (
                SELECT COUNT(*) AS "quantity"
                FROM "appointments"
                WHERE "provider_id" IS NOT NULL
                GROUP BY "provider_id", "date"
                HAVING COUNT(*) > 1
            ) AS "duplicates"
        `);

        if (slots > 0) {
            throw new Error(
                `Não é possível criar a restrição única de agendamentos: há ${slots} horário(s) com mais de um ` +
                    `agendamento para o mesmo prestador (${total} agendamentos envolvidos). Nenhum dado foi alterado. ` +
                    'Resolva os duplicados e rode a migration novamente. Para localizá-los: ' +
                    'SELECT provider_id, date, COUNT(*), array_agg(id ORDER BY created_at) AS ids FROM appointments ' +
                    'WHERE provider_id IS NOT NULL GROUP BY provider_id, date HAVING COUNT(*) > 1 ORDER BY date;',
            );
        }

        await queryRunner.createUniqueConstraint(
            'appointments',
            new TableUnique({
                name: 'UniqueAppointmentProviderDate',
                columnNames: ['provider_id', 'date'],
            }),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.dropUniqueConstraint('appointments', 'UniqueAppointmentProviderDate');
    }
}
