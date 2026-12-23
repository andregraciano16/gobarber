import { BlockList, isIP } from 'net';

const DEFAULT_SMTP_PORT = 587;
const DEFAULT_FROM_NAME = 'Equipe GoBarber';

const localNetworks = new BlockList();
localNetworks.addSubnet('127.0.0.0', 8);
localNetworks.addSubnet('10.0.0.0', 8);
localNetworks.addSubnet('172.16.0.0', 12);
localNetworks.addSubnet('192.168.0.0', 16);
localNetworks.addAddress('::1', 'ipv6');
localNetworks.addSubnet('fc00::', 7, 'ipv6');

export interface ISmtpMailConfig {
    driver: 'smtp';
    host: string;
    port: number;
    user: string;
    pass: string;
    from: {
        name: string;
        email: string;
    };
    // O link de redefinição de senha sairia em http para fora da rede local.
    insecureLink: boolean;
}

export type MailConfig = { driver: 'ethereal' } | ISmtpMailConfig;

function parseWebUrl(value: string): URL {
    // O new URL aceitaria "https:exemplo" e espaços, mas o link usa o valor como foi escrito.
    if (!/^https?:\/\/\S+$/i.test(value) || !URL.canParse(value)) {
        throw new Error('APP_WEB_URL must be a valid http or https URL (it goes in the password reset link)');
    }
    return new URL(value);
}

function isLocalHost(hostname: string): boolean {
    const host = hostname.replace(/^\[|\]$/g, '');
    const version = isIP(host);
    return host === 'localhost' || (version > 0 && localNetworks.check(host, version === 6 ? 'ipv6' : 'ipv4'));
}

// Nenhum erro daqui mostra o valor recebido: uma senha colada na variável errada (ou uma URL com
// usuário e senha) iria parar no log.
export function parseMailConfig(env: NodeJS.ProcessEnv): MailConfig {
    const required = (name: string) => env[name]?.trim() ? env[name] : undefined;

    // O padrão é só para desenvolvimento: em produção, esquecer a variável deixaria os e-mails sem
    // entrega e os links de redefinição de senha em um serviço de teste.
    if (!env.MAIL_DRIVER) {
        const filled = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].filter(required);
        if (filled.length > 0) {
            throw new Error(`MAIL_DRIVER must be set to "smtp" or "ethereal" when these are filled: ${filled.join(', ')}`);
        }
        if (env.NODE_ENV === 'production') {
            throw new Error('MAIL_DRIVER must be set to "smtp" or "ethereal" when NODE_ENV is production');
        }
    }

    const driver = env.MAIL_DRIVER || 'ethereal';

    if (driver === 'ethereal') {
        return { driver };
    }

    if (driver !== 'smtp') {
        throw new Error('MAIL_DRIVER must be "ethereal" or "smtp"');
    }

    const host = required('SMTP_HOST');
    const user = required('SMTP_USER');
    const pass = required('SMTP_PASS');
    const email = required('MAIL_FROM_EMAIL');
    const webUrl = required('APP_WEB_URL');

    if (!host || !user || !pass || !email || !webUrl) {
        const missing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM_EMAIL', 'APP_WEB_URL']
            .filter(name => !required(name));
        throw new Error(`Missing required environment variables for MAIL_DRIVER=smtp: ${missing.join(', ')}`);
    }

    if (!isIP(host) && !/^[\w-]+(\.[\w-]+)*$/.test(host)) {
        throw new Error('SMTP_HOST must be only a host name or IP address, without protocol, port or credentials');
    }

    const port = env.SMTP_PORT || String(DEFAULT_SMTP_PORT);
    if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        throw new Error('SMTP_PORT must be an integer from 1 to 65535');
    }

    // \p{Cc} são os caracteres de controle. O domínio é uma sequência de partes separadas por um ponto.
    if (!/^[^\s\p{Cc}@<>",;:]+@[^\s\p{Cc}@<>",;:.]+(\.[^\s\p{Cc}@<>",;:.]+)+$/u.test(email)) {
        throw new Error('MAIL_FROM_EMAIL must be only an email address (the sender name goes in MAIL_FROM_NAME)');
    }

    const fromName = env.MAIL_FROM_NAME || '';
    if (/\p{Cc}/u.test(fromName)) {
        throw new Error('MAIL_FROM_NAME must not have line breaks or other control characters');
    }

    const { protocol, hostname } = parseWebUrl(webUrl);

    return {
        driver,
        host,
        port: Number(port),
        user,
        pass,
        from: { name: fromName.trim() || DEFAULT_FROM_NAME, email },
        insecureLink: protocol === 'http:' && !isLocalHost(hostname),
    };
}

export default parseMailConfig(process.env);
