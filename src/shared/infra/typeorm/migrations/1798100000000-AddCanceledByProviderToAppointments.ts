import { MigrationInterface, QueryRunner, TableColumn, TableIndex } from 'typeorm';

// O repositório reconhece o horário repetido por este nome.
const uniqueProviderDate = (where: string) =>
    new TableIndex({
        name: 'UniqueAppointmentProviderDate',
        columnNames: ['provider_id', 'date'],
        isUnique: true,
        where,
    });

export class AddCanceledByProviderToAppointments1798100000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        // Bloqueia escritas até o fim da transação: nenhum repetido entra enquanto não há índice único.
        // Já no modo exigido pelo ALTER TABLE, para não haver promoção de lock (risco de deadlock).
        await queryRunner.query('LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE');

        await queryRunner.addColumn(
            'appointments',
            new TableColumn({
                name: 'canceled_by_provider',
                type: 'boolean',
                default: false,
            }),
        );

        await queryRunner.dropIndex('appointments', 'UniqueAppointmentProviderDate');
        await queryRunner.createIndex(
            'appointments',
            uniqueProviderDate('"canceled_at" IS NULL OR "canceled_by_provider"'),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // Também impede um cancelamento entre a verificação e a remoção da coluna.
        await queryRunner.query('LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE');

        const [{ total }] = await queryRunner.query(
            'SELECT COUNT(*)::int AS "total" FROM "appointments" WHERE "canceled_by_provider"',
        );

        if (total > 0) {
            throw new Error(
                `Não é possível desfazer o cancelamento pelo prestador: há ${total} agendamento(s) cancelado(s) por ele, ` +
                    'cujos horários voltariam a ficar livres. Nenhum dado foi alterado. ' +
                    'Faça um backup, libere os horários e desfaça a migration novamente. Para localizá-los: ' +
                    'SELECT id, provider_id, date FROM appointments WHERE canceled_by_provider ORDER BY date; ' +
                    'Para liberá-los, mantendo o cancelamento: ' +
                    'UPDATE appointments SET canceled_by_provider = false WHERE canceled_by_provider;',
            );
        }

        await queryRunner.dropIndex('appointments', 'UniqueAppointmentProviderDate');
        await queryRunner.createIndex('appointments', uniqueProviderDate('"canceled_at" IS NULL'));
        await queryRunner.dropColumn('appointments', 'canceled_by_provider');
    }
}
