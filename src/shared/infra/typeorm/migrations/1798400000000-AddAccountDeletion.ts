import { MigrationInterface, QueryRunner, TableCheck, TableColumn, TableForeignKey, TableIndex } from 'typeorm';

const userKey = (name: string, columnName: string) =>
    new TableForeignKey({
        name,
        columnNames: [columnName],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        // Sem a pessoa, o aviso não serve a ninguém ou ainda traria o nome dela.
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
    });

// A exclusão procura os avisos pelos dois lados, lidos ou não: o índice que já existe só tem os não lidos.
const INDICES = [
    new TableIndex({ name: 'NotificationByRecipient', columnNames: ['recipient_id'] }),
    new TableIndex({ name: 'NotificationByAuthor', columnNames: ['author_id'] }),
];

const PERSONAL_COLUMNS = ['name', 'email', 'password'];

export class AddAccountDeletion1798400000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        // Na ordem em que a API usa as tabelas e já no modo exigido pelo ALTER TABLE (risco de deadlock).
        await queryRunner.query('LOCK TABLE "users", "notifications" IN ACCESS EXCLUSIVE MODE');

        // Nulos, e não valores neutros: NULLs não se repetem no índice único do e-mail, e ninguém entra com eles.
        for (const column of PERSONAL_COLUMNS) {
            await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "${column}" DROP NOT NULL`);
        }
        await queryRunner.addColumn(
            'users',
            new TableColumn({ name: 'deleted_at', type: 'timestamp with time zone', isNullable: true }),
        );
        // A conta ativa continua exigindo os dados, e nada consegue regravá-los numa excluída.
        await queryRunner.createCheckConstraint(
            'users',
            new TableCheck({
                name: 'UserDeletedWithoutPersonalData',
                expression:
                    'CASE WHEN "deleted_at" IS NULL ' +
                    'THEN "name" IS NOT NULL AND "email" IS NOT NULL AND "password" IS NOT NULL ' +
                    'ELSE "name" IS NULL AND "email" IS NULL AND "password" IS NULL AND "avatar" IS NULL AND NOT "is_provider" END',
            }),
        );

        await queryRunner.query(`
            DELETE FROM "notifications"
            WHERE NOT EXISTS (SELECT 1 FROM "users" WHERE "users"."id" = "notifications"."recipient_id")
        `);

        // Os avisos antigos ficam sem autor: não há como saber quem foi, então perdem o nome, que a exclusão não acharia.
        await queryRunner.addColumn(
            'notifications',
            new TableColumn({ name: 'author_id', type: 'uuid', isNullable: true }),
        );
        const date = String.raw`\d{2}/\d{2}/\d{4} às \d{2}:\d{2}`;
        const replacements = [
            [`^(Novo agendamento para ${date}|Agendamento de ${date} cancelado por): .*$`, String.raw`\1: Um cliente`],
            [`^(Seu horário de ${date} foi cancelado pelo cabeleireiro): .*$`, String.raw`\1`],
        ];
        for (const [pattern, replacement] of replacements) {
            // SQL direto para não mexer em updated_at.
            await queryRunner.query(
                'UPDATE "notifications" SET "content" = regexp_replace("content", $1, $2) WHERE "content" ~ $1',
                [pattern, replacement],
            );
        }

        await queryRunner.createIndices('notifications', INDICES);
        await queryRunner.createForeignKeys('notifications', [
            userKey('NotificationRecipient', 'recipient_id'),
            userKey('NotificationAuthor', 'author_id'),
        ]);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // Também impede uma exclusão entre a verificação e a remoção da coluna.
        await queryRunner.query('LOCK TABLE "users", "notifications" IN ACCESS EXCLUSIVE MODE');

        const [{ total }] = await queryRunner.query(
            'SELECT COUNT(*)::int AS "total" FROM "users" WHERE "deleted_at" IS NOT NULL',
        );

        if (total > 0) {
            throw new Error(
                `Não é possível desfazer a exclusão de contas: há ${total} conta(s) excluída(s), sem nome, e-mail nem senha, ` +
                    'que a versão anterior trataria como ativas. Nenhum dado foi alterado. ' +
                    'Faça um backup, apague-as e desfaça a migration novamente. Os agendamentos ficam, mas deixam de ' +
                    'indicar de quem eram. Para localizá-las: ' +
                    'SELECT id, deleted_at FROM users WHERE deleted_at IS NOT NULL ORDER BY deleted_at; ' +
                    'Para apagá-las: DELETE FROM users WHERE deleted_at IS NOT NULL;',
            );
        }

        await queryRunner.dropForeignKey('notifications', 'NotificationAuthor');
        await queryRunner.dropForeignKey('notifications', 'NotificationRecipient');
        await queryRunner.dropIndices('notifications', INDICES);
        await queryRunner.dropColumn('notifications', 'author_id');
        await queryRunner.dropCheckConstraint('users', 'UserDeletedWithoutPersonalData');
        await queryRunner.dropColumn('users', 'deleted_at');
        for (const column of PERSONAL_COLUMNS) {
            await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "${column}" SET NOT NULL`);
        }
    }
}
