import 'reflect-metadata';
import 'dotenv/config';
import timezoneConfig from '@config/timezone';
import { parseFlag } from '@config/parsers/flag';
import path from 'path';
import { DataSource } from 'typeorm';

// Os globs são relativos a este arquivo: em dev/test/CLI ele roda de src/ (.ts)
// e no build roda de dist/ (.js), então o mesmo padrão serve aos dois casos.
// O CLI do TypeORM exige que este arquivo exporte uma única instância de DataSource.
const requiredEnvs = ['DB_USER', 'DB_PASS', 'DB_NAME'];
const missingEnvs = requiredEnvs.filter(name => !process.env[name]);

if (missingEnvs.length > 0) {
    throw new Error(
        `Missing required database environment variables: ${missingEnvs.join(', ')}. Check your .env file (see .env.example).`,
    );
}

const rootDir = path.resolve(__dirname, '..', '..', '..');

// O TypeORM executa todo arquivo que casar: um teste nessas pastas impediria a API e as migrations de subir.
const classFiles = '!(*.spec).{ts,js}';

const AppDataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 5432),
    username: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME,
    // Desligado, fica undefined: o pg ainda respeita o PGSSLMODE do ambiente. Ligado, sempre confere o certificado.
    ssl: parseFlag('DB_SSL', process.env.DB_SSL) ? { rejectUnauthorized: true } : undefined,
    // Vale também para a espera por uma conexão livre do pool (de 10).
    connectTimeoutMS: 10 * 1000,
    extra: {
        // Vai na abertura de cada conexão, inclusive nas refeitas depois de uma queda do banco.
        // Fica depois do PGOPTIONS do ambiente, que o pg ignora quando recebe esta opção.
        options: [process.env.PGOPTIONS, `-c timezone=${timezoneConfig.timezone}`].filter(Boolean).join(' '),
    },
    synchronize: false,
    // Falha em vez de ignorar silenciosamente filtros undefined (ex.: where: { id: undefined }
    // retornaria o primeiro registro). null mantém o comportamento padrão (ignore).
    invalidWhereValuesBehavior: { null: 'ignore', undefined: 'throw' },
    logging: false,
    entities: [
        path.join(rootDir, 'modules', '**', 'infra', 'typeorm', 'entities', classFiles),
    ],
    migrations: [
        path.join(rootDir, 'shared', 'infra', 'typeorm', 'migrations', classFiles),
    ],
});

export default AppDataSource;
