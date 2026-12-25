import { spawnSync } from 'child_process';
import path from 'path';

import { parseTimezone } from './timezone';

// Cada um abre um processo do Node, o que demora em máquina ocupada.
const PROCESS_TIMEOUT = 30000;

// Processo à parte: dentro do Jest process.env é uma cópia, e mudar TZ não tem efeito.
function run(appTimezone: string | undefined, machineTimezone: string) {
    const env = { ...process.env, TZ: machineTimezone, APP_TIMEZONE: appTimezone };
    const script = `
        const before = new Date(0).getTimezoneOffset();
        require(${JSON.stringify(path.resolve(__dirname, '..', 'timezone.ts'))});
        console.log(before, new Date('2020-05-20T11:00:00.000Z').getHours());
    `;
    const { stdout, stderr } = spawnSync(
        process.execPath,
        ['-r', 'ts-node/register/transpile-only', '-e', script],
        { env, encoding: 'utf8' },
    );
    return { stdout: stdout.trim(), stderr };
}

describe('timezone', () => {
    it.each([
        [undefined, 'America/Sao_Paulo'],
        ['', 'America/Sao_Paulo'],
        ['America/Sao_Paulo', 'America/Sao_Paulo'],
        ['Asia/Kolkata', 'Asia/Kolkata'],
        ['Etc/GMT+3', 'Etc/GMT+3'],
        ['UTC', 'UTC'],
    ])('should read %p as %p', (value, timezone) => {
        expect(parseTimezone(value)).toBe(timezone);
    });

    it.each(['Foo/Bar', 'BRT', 'GMT+3', '-03:00', '+0300', '3', ' America/Sao_Paulo', 'UTC -c x=1'])('should refuse %p', value => {
        expect(() => parseTimezone(value)).toThrow('APP_TIMEZONE');
    });

    it('should move the process to the business time zone, whatever the machine uses', () => {
        expect(run(undefined, 'UTC').stdout).toBe('0 8');
        expect(run(undefined, 'Asia/Tokyo').stdout).toBe('-540 8');
        expect(run('Asia/Tokyo', 'UTC').stdout).toBe('0 20');
    }, PROCESS_TIMEOUT);

    // O Intl aceita qualquer caixa, mas o Node ignoraria o valor em TZ e usaria UTC sem avisar.
    // Londres só difere de UTC no horário de verão.
    it.each(['america/sao_paulo', 'europe/london'])('should refuse %s, that the process would silently ignore', timezone => {
        const { stdout, stderr } = run(timezone, 'America/Sao_Paulo');

        expect(stdout).toBe('');
        expect(stderr).toContain('APP_TIMEZONE');
    }, PROCESS_TIMEOUT);
});
