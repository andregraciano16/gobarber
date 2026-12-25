import { QueryRunner } from 'typeorm';

import { AddAccountDeletion1798400000000 as Migration } from './migrations/1798400000000-AddAccountDeletion';

// Este spec fica fora de migrations/ porque o data-source carrega todos os .ts daquela pasta.
function fakeQueryRunner(total = 0) {
    const calls: string[] = [];
    const record = (name: string) =>
        jest.fn(async (table: string, target: unknown) => {
            const names = [target].flat().map(item => (typeof item === 'string' ? item : (item as { name: string }).name));
            calls.push([name, table, ...names].join(' '));
        });
    const query = jest.fn(async (sql: string) => {
        calls.push(sql.trim().replace(/\s+/g, ' ').slice(0, 60));
        return sql.includes('COUNT') ? [{ total }] : undefined;
    });
    const steps = Object.fromEntries(
        [
            'addColumn', 'dropColumn', 'createCheckConstraint', 'dropCheckConstraint', 'createForeignKeys', 'dropForeignKey',
            'createIndices', 'dropIndices',
        ].map(name => [name, record(name)]),
    );
    return { calls, query, steps, queryRunner: { query, ...steps } as unknown as QueryRunner };
}

const LOCK = 'LOCK TABLE "users", "notifications" IN ACCESS EXCLUSIVE MOD';

describe('AddAccountDeletion', () => {
    it('should lock, release the personal columns, delete the orphans, clean the texts and only then create the keys', async () => {
        const { calls, steps, queryRunner } = fakeQueryRunner();

        await new Migration().up(queryRunner);

        expect(calls).toEqual([
            expect.stringContaining(LOCK),
            ...['name', 'email', 'password'].map(column => `ALTER TABLE "users" ALTER COLUMN "${column}" DROP NOT NULL`),
            'addColumn users deleted_at',
            'createCheckConstraint users UserDeletedWithoutPersonalData',
            expect.stringMatching(/^DELETE FROM "notifications" WHERE NOT EXISTS/),
            'addColumn notifications author_id',
            expect.stringMatching(/^UPDATE "notifications" SET "content"/),
            expect.stringMatching(/^UPDATE "notifications" SET "content"/),
            'createIndices notifications NotificationByRecipient NotificationByAuthor',
            'createForeignKeys notifications NotificationRecipient NotificationAuthor',
        ]);
        for (const [, column] of steps.addColumn.mock.calls) {
            expect(column).toMatchObject({ isNullable: true, default: undefined });
        }
        expect(steps.createForeignKeys.mock.calls[0][1]).toMatchObject([
            { columnNames: ['recipient_id'], referencedTableName: 'users', onDelete: 'CASCADE' },
            { columnNames: ['author_id'], referencedTableName: 'users', onDelete: 'CASCADE' },
        ]);
    });

    // A expressão é do Postgres, mas esta também vale no JS (o ponto dele não casa com quebra de linha: daí o "s").
    it.each([
        ['Novo agendamento para 29/12/2026 às 09:00: Ana: Souza', 'Novo agendamento para 29/12/2026 às 09:00: Um cliente'],
        ['Novo agendamento para 29/12/2026 às 09:00: ', 'Novo agendamento para 29/12/2026 às 09:00: Um cliente'],
        [
            'Agendamento de 29/12/2026 às 09:00 cancelado por: Ana cancelado por: Bia',
            'Agendamento de 29/12/2026 às 09:00 cancelado por: Um cliente',
        ],
        [
            'Seu horário de 29/12/2026 às 09:00 foi cancelado pelo cabeleireiro: Ana\nSouza',
            'Seu horário de 29/12/2026 às 09:00 foi cancelado pelo cabeleireiro',
        ],
        ...[
            'Seu horário de 29/12/2026 às 09:00 foi cancelado pelo cabeleireiro',
            'Novo agendamento para dia 29/12/2026 às 09:00h',
            'Agendamento do dia 29/12/2026 às 09:00h cancelado pelo cliente',
            'Aviso: Novo agendamento para 29/12/2026 às 09:00: Ana',
            'Agendamento de amanhã cancelado por: Ana',
        ].map(text => [text, text]),
    ])('should turn %j into %j', async (text, expected) => {
        const { query, queryRunner } = fakeQueryRunner();
        await new Migration().up(queryRunner);

        const cleaned = (query.mock.calls as unknown as [string, [string, string]?][])
            .flatMap(([, parameters]) => (parameters ? [parameters] : []))
            .reduce((content, [pattern, to]) => content.replace(new RegExp(pattern, 's'), to.replace('\\1', '$1')), text);

        expect(cleaned).toBe(expected);
    });

    it('should abort the revert without changing anything when there are deleted accounts', async () => {
        const { calls, queryRunner } = fakeQueryRunner(2);

        await expect(new Migration().down(queryRunner)).rejects.toThrow(
            /há 2 conta\(s\) excluída\(s\).*Nenhum dado foi alterado\..*DELETE FROM users WHERE deleted_at IS NOT NULL;$/,
        );

        expect(calls).toEqual([expect.stringContaining(LOCK), expect.stringMatching(/^SELECT COUNT/)]);
    });

    it('should remove the keys and the columns and require the personal data again on revert', async () => {
        const { calls, queryRunner } = fakeQueryRunner();

        await new Migration().down(queryRunner);

        expect(calls.slice(2)).toEqual([
            'dropForeignKey notifications NotificationAuthor',
            'dropForeignKey notifications NotificationRecipient',
            'dropIndices notifications NotificationByRecipient NotificationByAuthor',
            'dropColumn notifications author_id',
            'dropCheckConstraint users UserDeletedWithoutPersonalData',
            'dropColumn users deleted_at',
            ...['name', 'email', 'password'].map(column => `ALTER TABLE "users" ALTER COLUMN "${column}" SET NOT NULL`),
        ]);
    });
});
