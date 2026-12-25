import { ChildProcess, spawn } from 'child_process';
import { AddressInfo, createServer } from 'net';
import path from 'path';

const PROCESS_TIMEOUT = 60 * 1000;

// Processo à parte, só com as variáveis dadas: nem as do Jest nem as do .env da máquina.
function run(env: NodeJS.ProcessEnv) {
    const api: ChildProcess = spawn(
        process.execPath,
        ['-r', 'ts-node/register/transpile-only', '-r', 'tsconfig-paths/register', path.resolve(__dirname, 'server.ts')],
        { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, DOTENV_CONFIG_PATH: 'no-such-file', ...env } },
    );
    let output = '';
    api.stdout?.on('data', data => { output += data; });
    api.stderr?.on('data', data => { output += data; });
    return {
        api,
        ended: new Promise<{ code: number | null; output: string }>(resolve => {
            api.on('close', code => resolve({ code, output }));
        }),
    };
}

// No Windows, o SIGTERM encerra o processo sem avisá-lo.
const itWithSignals = process.platform === 'win32' ? it.skip : it;

describe('server', () => {
    it('should not start in production without the variables, and name all of them', async () => {
        const { code, output } = await run({ NODE_ENV: 'production' }).ended;

        expect(code).toBe(1);
        for (const name of [
            'APP_SECRET', 'APP_WEB_URL', 'APP_API_URL', 'MAIL_DRIVER', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM_EMAIL',
            'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASS', 'DB_NAME', 'REDIS_HOST', 'REDIS_PORT', 'TRUST_PROXY_HOPS',
        ]) {
            expect(output).toContain(name);
        }
    }, PROCESS_TIMEOUT);

    itWithSignals('should exit with 0 on a SIGTERM received while connecting to the database', async () => {
        // Aceita a conexão e nunca responde.
        const database = createServer();
        await new Promise<void>(resolve => { database.listen(0, '127.0.0.1', resolve); });
        const connected = new Promise(resolve => { database.once('connection', resolve); });

        const { api, ended } = run({
            APP_SECRET: 'secret',
            DB_PORT: String((database.address() as AddressInfo).port),
            DB_USER: 'user',
            DB_PASS: 'pass',
            DB_NAME: 'name',
        });
        await connected;
        api.kill('SIGTERM');

        const { code, output } = await ended;
        database.close();
        expect(output).toContain('SIGTERM received, shutting down');
        expect(code).toBe(0);
    }, PROCESS_TIMEOUT);
});
