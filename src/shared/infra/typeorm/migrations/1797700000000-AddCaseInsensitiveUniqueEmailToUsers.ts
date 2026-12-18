import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCaseInsensitiveUniqueEmailToUsers1797700000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        // Bloqueia escritas até o fim da transação: nenhum repetido entra entre a verificação e a criação.
        // Já no modo mais forte, para não haver promoção de lock (risco de deadlock).
        await queryRunner.query('LOCK TABLE "users" IN ACCESS EXCLUSIVE MODE');

        // O índice e a conversão usam o LOWER do banco; a API usa o toLowerCase do JS. Em locale turco, por
        // exemplo, LOWER('I') não é 'i' e os dois divergem até em e-mails comuns.
        const [{ asciiLower }] = await queryRunner.query(
            `SELECT LOWER('ABCDEFGHIJKLMNOPQRSTUVWXYZ') = 'abcdefghijklmnopqrstuvwxyz' AS "asciiLower"`,
        );

        if (!asciiLower) {
            throw new Error(
                'Não é possível converter os e-mails para minúsculas: o locale deste banco não converte as letras ' +
                    'de A a Z da forma esperada pela API. Nenhum dado foi alterado. Para conferir o locale: ' +
                    'SELECT datcollate, datctype, daticulocale FROM pg_database WHERE datname = current_database();',
            );
        }

        // Fora do ASCII as duas conversões também podem divergir (İ, Σ final, sinal Kelvin, ctype C), e o UPDATE
        // trocaria um endereço por outro ou o deixaria inalcançável. Só passam os que nenhuma das duas altera.
        const nonAscii: { email: string; lower: string }[] = await queryRunner.query(`
            SELECT "email", LOWER("email") AS "lower"
            FROM "users"
            WHERE octet_length("email") <> char_length("email")
        `);
        const unsafe = nonAscii.filter(({ email, lower }) => email !== lower || email !== email.toLowerCase());

        if (unsafe.length > 0) {
            throw new Error(
                `Não é possível converter os e-mails para minúsculas com segurança: há ${unsafe.length} usuário(s) com ` +
                    'letras maiúsculas em e-mail que contém caracteres fora do ASCII. Nenhum dado foi alterado. ' +
                    'Corrija esses e-mails manualmente e rode a migration novamente. Para localizar os e-mails com ' +
                    'esses caracteres (os que já estão em minúsculas podem ficar como estão): ' +
                    'SELECT id, email FROM users WHERE octet_length(email) <> char_length(email) ORDER BY email;',
            );
        }

        const [{ emails, total }] = await queryRunner.query(`
            SELECT COUNT(*)::int AS "emails", COALESCE(SUM("quantity"), 0)::int AS "total"
            FROM (
                SELECT COUNT(*) AS "quantity"
                FROM "users"
                GROUP BY LOWER("email")
                HAVING COUNT(*) > 1
            ) AS "duplicates"
        `);

        if (emails > 0) {
            throw new Error(
                `Não é possível tornar os e-mails únicos sem diferenciar maiúsculas: há ${emails} e-mail(s) repetido(s) ` +
                    `(${total} usuários envolvidos). Nenhum dado foi alterado. ` +
                    'Resolva os repetidos e rode a migration novamente. Para localizá-los: ' +
                    'SELECT LOWER(email) AS email, COUNT(*), array_agg(id ORDER BY created_at) AS ids FROM users ' +
                    'GROUP BY LOWER(email) HAVING COUNT(*) > 1 ORDER BY 1;',
            );
        }

        // SQL direto para não mexer em updated_at.
        await queryRunner.query('UPDATE "users" SET "email" = LOWER("email") WHERE "email" <> LOWER("email")');

        // Índice por expressão: o TypeORM não o representa nas entidades e também não o enxerga ao comparar
        // o banco com elas, então migration:generate não tenta removê-lo.
        await queryRunner.query('CREATE UNIQUE INDEX "UniqueUserEmailCaseInsensitive" ON "users" (LOWER("email"))');
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // Remove só o índice: a caixa original dos e-mails não foi guardada e não volta.
        await queryRunner.query('DROP INDEX "UniqueUserEmailCaseInsensitive"');
    }
}
