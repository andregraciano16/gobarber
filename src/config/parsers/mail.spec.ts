import { parseMailConfig } from './mail';

const pass = 'S3cr3t-pass';
const smtp = {
    MAIL_DRIVER: 'smtp',
    SMTP_HOST: 'smtp.example.com',
    SMTP_USER: 'user',
    SMTP_PASS: pass,
    MAIL_FROM_EMAIL: 'no-reply@example.com',
    APP_WEB_URL: 'https://web.example.com',
};

function errorOf(env: NodeJS.ProcessEnv): string {
    try {
        parseMailConfig(env);
    } catch (err) {
        return (err as Error).message;
    }
    throw new Error('The configuration was accepted');
}

describe('parseMailConfig', () => {
    it.each([undefined, '', 'ethereal'])('should use ethereal and require nothing when MAIL_DRIVER is %p', driver => {
        expect(parseMailConfig({ MAIL_DRIVER: driver, SMTP_PORT: 'ignored' })).toEqual({ driver: 'ethereal' });
    });

    it.each(['SMTP', 'ses', 'smtp://user:S3cr3t-pass@smtp.example.com'])('should refuse the driver %p', driver => {
        expect(errorOf({ ...smtp, MAIL_DRIVER: driver })).toContain('MAIL_DRIVER');
    });

    it('should read the smtp settings with the defaults', () => {
        expect(parseMailConfig(smtp)).toEqual({
            driver: 'smtp',
            host: 'smtp.example.com',
            port: 587,
            user: 'user',
            pass,
            from: { name: 'Equipe GoBarber', email: 'no-reply@example.com' },
            insecureLink: false,
        });
    });

    it('should read the port and the sender name', () => {
        expect(parseMailConfig({ ...smtp, SMTP_PORT: '465', MAIL_FROM_NAME: 'Barbearia' })).toMatchObject({
            port: 465,
            from: { name: 'Barbearia' },
        });
    });

    it.each(['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'])('should ask for MAIL_DRIVER when only %s is filled', name => {
        for (const driver of [undefined, '']) {
            const message = errorOf({ MAIL_DRIVER: driver, [name]: pass });
            expect(message).toMatch(new RegExp(`^MAIL_DRIVER must be set.*: ${name}$`));
            expect(message).not.toContain(pass);
        }
        expect(parseMailConfig({ [name]: '  ' })).toEqual({ driver: 'ethereal' });
        expect(parseMailConfig({ MAIL_DRIVER: 'ethereal', [name]: pass })).toEqual({ driver: 'ethereal' });
    });

    it('should accept only smtp in production', () => {
        expect(errorOf({ NODE_ENV: 'production' })).toContain('MAIL_DRIVER');
        for (const driver of ['', 'ethereal']) {
            const message = errorOf({ ...smtp, NODE_ENV: 'production', MAIL_DRIVER: driver });
            expect(message).toBe('MAIL_DRIVER must be "smtp" when NODE_ENV is production');
        }
        expect(parseMailConfig({ ...smtp, NODE_ENV: 'production' })).toMatchObject({ driver: 'smtp' });
    });

    it.each(['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM_EMAIL', 'APP_WEB_URL'])('should name only %s when it is missing', name => {
        for (const value of [undefined, '', '  ']) {
            const message = errorOf({ ...smtp, [name]: value });
            const named = Object.keys(smtp).filter(variable => variable !== 'MAIL_DRIVER' && message.includes(variable));
            expect(named).toEqual([name]);
            expect(message).not.toContain(pass);
        }
    });

    it('should name every missing variable at once', () => {
        expect(errorOf({ MAIL_DRIVER: 'smtp' })).toContain('SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM_EMAIL, APP_WEB_URL');
    });

    // Inclui a senha colada na variável errada.
    it.each([
        ['SMTP_PORT', '0'],
        ['SMTP_PORT', '65536'],
        ['SMTP_PORT', '587.5'],
        ['SMTP_PORT', '-1'],
        ['SMTP_PORT', pass],
        ['SMTP_HOST', 'smtp.example.com:587'],
        ['SMTP_HOST', 'smtp.example.com 587'],
        ['SMTP_HOST', `smtp://user:${pass}@smtp.example.com`],
        ['MAIL_FROM_EMAIL', 'no-reply'],
        ['MAIL_FROM_EMAIL', 'GoBarber <no-reply@example.com>'],
        ['MAIL_FROM_EMAIL', pass],
        ['MAIL_FROM_NAME', `${pass}\n`],
        ['APP_WEB_URL', pass],
        ['APP_WEB_URL', `ftp://user:${pass}@web.example.com`],
        ['APP_WEB_URL', `https://web.example.com ${pass}`],
        ['APP_WEB_URL', `https://user:${pass}@`],
    ])('should refuse %s=%p without showing the password', (name, value) => {
        const message = errorOf({ ...smtp, [name]: value });
        expect(message).toContain(name);
        expect(message).not.toContain(pass);
    });

    it.each(['127.0.0.1', '::1', 'localhost', 'smtp_relay'])('should accept the host %p', host => {
        expect(parseMailConfig({ ...smtp, SMTP_HOST: host })).toMatchObject({ host });
    });

    it.each([
        ['MAIL_FROM_EMAIL', 'no-reply@example.com\n'],
        ['MAIL_FROM_EMAIL', 'no-reply@example.com\r\nBcc: other@example.com'],
        ['MAIL_FROM_EMAIL', 'no-reply@example.com,other@example.com'],
        ['MAIL_FROM_EMAIL', 'no-reply\0@example.com'],
        ['MAIL_FROM_EMAIL', 'no-reply@exam\x7fple.com'],
        ['MAIL_FROM_EMAIL', 'no-reply@example..com'],
        ['MAIL_FROM_EMAIL', 'no-reply@.example.com'],
        ['MAIL_FROM_EMAIL', 'no-reply@example.com.'],
        ['MAIL_FROM_NAME', 'GoBarber\r\nBcc: other@example.com'],
        ['MAIL_FROM_NAME', 'Go\0Barber'],
        ['APP_WEB_URL', 'web.example.com'],
        ['APP_WEB_URL', 'https:web.example.com'],
        ['APP_WEB_URL', 'https://'],
        ['SMTP_HOST', ' smtp.example.com'],
        ['SMTP_HOST', 'smtp.example.com\n'],
        ['SMTP_HOST', '"smtp.example.com"'],
        ['SMTP_PORT', '587abc'],
        ['SMTP_PORT', ' 587'],
        ['SMTP_PORT', '0x24B'],
    ])('should refuse the malformed value %s=%p', (name, value) => {
        expect(errorOf({ ...smtp, [name]: value })).toContain(name);
    });

    it('should use the default sender name when it has only spaces', () => {
        expect(parseMailConfig({ ...smtp, MAIL_FROM_NAME: '   ' })).toMatchObject({ from: { name: 'Equipe GoBarber' } });
    });

    it.each([
        ['https://web.example.com', false],
        ['http://localhost:3000', false],
        ['http://127.0.0.1:3000', false],
        ['http://[::1]:3000', false],
        ['http://10.0.0.5', false],
        ['http://172.31.0.5', false],
        ['http://192.168.0.5:3000', false],
        ['http://web.example.com', true],
        ['HTTP://web.example.com', true],
        ['http://localhost.example.com', true],
        ['http://172.32.0.5', true],
        ['http://203.0.113.5', true],
        ['http://[2001:db8::1]', true],
    ])('should tell whether the link of %s is insecure: %p', (url, insecureLink) => {
        expect(parseMailConfig({ ...smtp, APP_WEB_URL: url })).toMatchObject({ insecureLink });
    });

    it('should keep the spaces and the # of the password', () => {
        expect(parseMailConfig({ ...smtp, SMTP_PASS: ' p#ss word ' })).toMatchObject({ pass: ' p#ss word ' });
    });
});
