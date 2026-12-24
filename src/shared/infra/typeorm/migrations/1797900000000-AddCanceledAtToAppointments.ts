import { MigrationInterface, QueryRunner, TableColumn, TableIndex, TableUnique } from 'typeorm';

// O repositório reconhece o horário repetido por estes nomes: os índices herdam os das restrições.
const uniques = [
    { name: 'UniqueAppointmentProviderDate', columnNames: ['provider_id', 'date'] },
    { name: 'UniqueAppointmentUserDate', columnNames: ['user_id', 'date'] },
];

export class AddCanceledAtToAppointments1797900000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        // Bloqueia escritas até o fim da transação: nenhum repetido entra enquanto não há restrição.
        // Já no modo exigido pelo ALTER TABLE, para não haver promoção de lock (risco de deadlock).
        await queryRunner.query('LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE');

        await queryRunner.addColumn(
            'appointments',
            new TableColumn({
                name: 'canceled_at',
                type: 'timestamp with time zone',
                isNullable: true,
            }),
        );

        for (const { name, columnNames } of uniques) {
            await queryRunner.dropUniqueConstraint('appointments', name);
            await queryRunner.createIndex(
                'appointments',
                new TableIndex({ name, columnNames, isUnique: true, where: '"canceled_at" IS NULL' }),
            );
        }

        // A agenda também busca os cancelados, que ficam fora dos índices únicos.
        await queryRunner.createIndex(
            'appointments',
            new TableIndex({ name: 'AppointmentProviderDate', columnNames: ['provider_id', 'date'] }),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // Também impede um cancelamento entre a verificação e a remoção da coluna.
        await queryRunner.query('LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE');

        const [{ total }] = await queryRunner.query(
            'SELECT COUNT(*)::int AS "total" FROM "appointments" WHERE "canceled_at" IS NOT NULL',
        );

        if (total > 0) {
            throw new Error(
                `Não é possível desfazer o cancelamento de agendamentos: há ${total} agendamento(s) cancelado(s), que ` +
                    'voltariam a valer como ativos. Nenhum dado foi alterado. ' +
                    'Faça um backup, apague os cancelados e desfaça a migration novamente. Para localizá-los: ' +
                    'SELECT id, date, canceled_at FROM appointments WHERE canceled_at IS NOT NULL ORDER BY date; ' +
                    'Para apagá-los: DELETE FROM appointments WHERE canceled_at IS NOT NULL;',
            );
        }

        await queryRunner.dropIndex('appointments', 'AppointmentProviderDate');

        for (const { name, columnNames } of uniques) {
            await queryRunner.dropIndex('appointments', name);
            await queryRunner.createUniqueConstraint('appointments', new TableUnique({ name, columnNames }));
        }

        await queryRunner.dropColumn('appointments', 'canceled_at');
    }
}
