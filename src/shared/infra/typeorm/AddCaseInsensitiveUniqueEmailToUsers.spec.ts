import { QueryRunner } from 'typeorm';

import { AddCaseInsensitiveUniqueEmailToUsers1797700000000 as Migration } from './migrations/1797700000000-AddCaseInsensitiveUniqueEmailToUsers';

// Este spec fica fora de migrations/ porque o data-source carrega todos os .ts daquela pasta.
function fakeQueryRunner({
    emails = 0,
    total = 0,
    asciiLower = true,
    nonAscii = [] as { email: string; lower: string }[],
}) {
    const query = jest.fn(async (sql: string) => {
        if (sql.includes('"asciiLower"')) return [{ asciiLower }];
        if (sql.includes('octet_length')) return nonAscii;
        if (sql.includes('"duplicates"')) return [{ emails, total }];
        return undefined;
    });
    return { query, queryRunner: { query } as unknown as QueryRunner };
}

function expectNoChanges(query: jest.Mock) {
    expect(query).not.toHaveBeenCalledWith(expect.stringMatching(/^\s*(UPDATE|CREATE)/));
}

describe('AddCaseInsensitiveUniqueEmailToUsers', () => {
    it('should lock, check, convert and only then create the index', async () => {
        const { query, queryRunner } = fakeQueryRunner({});

        await new Migration().up(queryRunner);

        const statements = query.mock.calls.map(([sql]) => sql.trim());
        expect(statements).toHaveLength(6);
        expect(statements[0]).toBe('LOCK TABLE "users" IN ACCESS EXCLUSIVE MODE');
        expect(statements[1]).toMatch(/^SELECT LOWER/);
        expect(statements[2]).toMatch(/^SELECT .*octet_length/s);
        expect(statements[3]).toMatch(/^SELECT .*"duplicates"$/s);
        expect(statements[4]).toBe('UPDATE "users" SET "email" = LOWER("email") WHERE "email" <> LOWER("email")');
        expect(statements[5]).toBe('CREATE UNIQUE INDEX "UniqueUserEmailCaseInsensitive" ON "users" (LOWER("email"))');
    });

    it('should abort before changing anything when there are repeated emails', async () => {
        const { query, queryRunner } = fakeQueryRunner({ emails: 2, total: 5 });

        await expect(new Migration().up(queryRunner)).rejects.toThrow(
            /há 2 e-mail\(s\) repetido\(s\) \(5 usuários envolvidos\)\. Nenhum dado foi alterado\..*SELECT LOWER\(email\)/,
        );

        expectNoChanges(query);
    });

    it('should abort when the database does not lowercase ASCII letters as expected', async () => {
        const { query, queryRunner } = fakeQueryRunner({ asciiLower: false });

        await expect(new Migration().up(queryRunner)).rejects.toThrow(
            /o locale deste banco.*Nenhum dado foi alterado/,
        );

        expectNoChanges(query);
    });

    it.each([
        ['both conversions change it', 'JOSÉ@x.com', 'josé@x.com'],
        ['only the JS conversion changes it (ctype C)', 'É@x.com', 'É@x.com'],
        ['only the database conversion changes it', 'ß@x.com', 'ss@x.com'],
        ['it has a dotted capital I', '\u0130@x.com', 'i@x.com'],
        ['it has a final sigma', 'ΑΣ@x.com', 'ασ@x.com'],
        ['it has a Kelvin sign', '\u212A@x.com', 'k@x.com'],
    ])('should abort without exposing the non ASCII email when %s', async (_, email, lower) => {
        const { query, queryRunner } = fakeQueryRunner({
            nonAscii: [{ email, lower }, { email: 'joão@x.com', lower: 'joão@x.com' }],
        });

        const error: Error = await new Migration().up(queryRunner).then(
            () => { throw new Error('should have aborted'); },
            err => err,
        );

        expect(error.message).toMatch(/há 1 usuário\(s\).*Nenhum dado foi alterado\..*SELECT id, email FROM users/);
        expect(error.message).not.toContain('@');
        expectNoChanges(query);
    });

    it('should accept non ASCII emails that are already lowercase', async () => {
        const { query, queryRunner } = fakeQueryRunner({
            nonAscii: [{ email: 'joão@x.com', lower: 'joão@x.com' }],
        });

        await new Migration().up(queryRunner);

        expect(query).toHaveBeenCalledWith(expect.stringMatching(/^CREATE UNIQUE INDEX/));
    });

    it('should remove only the index on revert', async () => {
        const { query, queryRunner } = fakeQueryRunner({});

        await new Migration().down(queryRunner);

        expect(query.mock.calls).toEqual([['DROP INDEX "UniqueUserEmailCaseInsensitive"']]);
    });
});
