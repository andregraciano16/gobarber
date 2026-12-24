import { MigrationInterface, QueryRunner, Table, TableColumn, TableIndex } from 'typeorm';

// O repositório reconhece o horário repetido por este nome.
const uniqueProviderDate = (where: string) =>
    new TableIndex({
        name: 'UniqueAppointmentProviderDate',
        columnNames: ['provider_id', 'date'],
        isUnique: true,
        where,
    });

export class AddClosedDaysAndSlotReleased1798200000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        // Antes do lock dos agendamentos: a chave estrangeira bloqueia users, e excluir um usuário bloqueia as duas
        // tabelas nesta mesma ordem (risco de deadlock).
        await queryRunner.createTable(
            new Table({
                name: 'closed_days',
                columns: [
                    {
                        name: 'id',
                        type: 'uuid',
                        isPrimary: true,
                        generationStrategy: 'uuid',
                        default: 'uuid_generate_v4()',
                    },
                    {
                        name: 'provider_id',
                        type: 'uuid',
                    },
                    {
                        name: 'day',
                        type: 'date',
                    },
                    {
                        name: 'created_at',
                        type: 'timestamp',
                        default: 'now()',
                    },
                    {
                        name: 'updated_at',
                        type: 'timestamp',
                        default: 'now()',
                    },
                ],
                uniques: [
                    {
                        name: 'UniqueClosedDayProviderDay',
                        columnNames: ['provider_id', 'day'],
                    },
                ],
                foreignKeys: [
                    {
                        name: 'ClosedDayProvider',
                        referencedTableName: 'users',
                        referencedColumnNames: ['id'],
                        columnNames: ['provider_id'],
                        onDelete: 'CASCADE',
                        onUpdate: 'CASCADE',
                    },
                ],
            }),
        );

        // Bloqueia escritas até o fim da transação: nenhum repetido entra enquanto não há índice único.
        // Já no modo exigido pelo ALTER TABLE, para não haver promoção de lock (risco de deadlock).
        await queryRunner.query('LOCK TABLE "appointments" IN ACCESS EXCLUSIVE MODE');

        await queryRunner.addColumn(
            'appointments',
            new TableColumn({
                name: 'slot_released',
                type: 'boolean',
                default: false,
            }),
        );

        await queryRunner.dropIndex('appointments', 'UniqueAppointmentProviderDate');
        await queryRunner.createIndex(
            'appointments',
            uniqueProviderDate('"canceled_at" IS NULL OR ("canceled_by_provider" AND NOT "slot_released")'),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // Também impede um fechamento entre a verificação e a remoção. Na ordem em que a API usa as tabelas.
        await queryRunner.query('LOCK TABLE "closed_days", "appointments" IN ACCESS EXCLUSIVE MODE');

        // Os horários liberados que já passaram também contam: se foram agendados de novo, o índice anterior os recusa.
        const [{ released, closed, today }] = await queryRunner.query(`
            SELECT
                (SELECT COUNT(*)::int FROM "appointments" WHERE "slot_released") AS "released",
                (SELECT COUNT(*)::int FROM "closed_days" WHERE "day" >= CURRENT_DATE) AS "closed",
                to_char(CURRENT_DATE, 'YYYY-MM-DD') AS "today"
        `);

        const problems = [
            released > 0 &&
                `há ${released} agendamento(s) com o horário liberado, que voltaria a ficar bloqueado. Para localizá-los: ` +
                    'SELECT id, provider_id, date FROM appointments WHERE slot_released ORDER BY date; ' +
                    'Para mantê-los cancelados e com o horário livre, como se o cliente tivesse cancelado: ' +
                    'UPDATE appointments SET canceled_by_provider = false, slot_released = false WHERE slot_released;',
            closed > 0 &&
                `há ${closed} dia(s) fechado(s) de hoje em diante, que voltariam a aceitar agendamentos. Para localizá-los: ` +
                    `SELECT provider_id, day FROM closed_days WHERE day >= '${today}' ORDER BY day; ` +
                    'Combine com os prestadores e reabra-os: ' +
                    `DELETE FROM closed_days WHERE day >= '${today}';`,
        ].filter(Boolean);

        if (problems.length > 0) {
            throw new Error(
                'Não é possível desfazer o fechamento de dias. Nenhum dado foi alterado. ' +
                    `Faça um backup, resolva o que segue e desfaça a migration novamente: ${problems.join(' Além disso, ')}`,
            );
        }

        await queryRunner.dropIndex('appointments', 'UniqueAppointmentProviderDate');
        await queryRunner.createIndex(
            'appointments',
            uniqueProviderDate('"canceled_at" IS NULL OR "canceled_by_provider"'),
        );
        await queryRunner.dropColumn('appointments', 'slot_released');
        await queryRunner.dropTable('closed_days');
    }
}
