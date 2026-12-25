import { isIP } from 'net';

import { parsePort } from './port';
import { findUrlError, isInsecureUrl } from './url';

const DEFAULT_SMTP_PORT = 587;
const DEFAULT_FROM_NAME = 'Equipe GoBarber';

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

function findDriverError(env: NodeJS.ProcessEnv): string | undefined {
    // Em produção, o ethereal deixaria os e-mails sem entrega e os links de redefinição de senha em um serviço de teste.
    if (env.NODE_ENV === 'production') {
        return env.MAIL_DRIVER === 'smtp' ? undefined : 'MAIL_DRIVER must be "smtp" when NODE_ENV is production';
    }

    if (!env.MAIL_DRIVER) {
        const filled = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].filter(name => env[name]?.trim());
        return filled.length > 0
            ? `MAIL_DRIVER must be set to "smtp" or "ethereal" when these are filled: ${filled.join(', ')}`
            : undefined;
    }

    return ['ethereal', 'smtp'].includes(env.MAIL_DRIVER) ? undefined : 'MAIL_DRIVER must be "ethereal" or "smtp"';
}

// Nenhum erro daqui mostra o valor recebido: uma senha colada na variável errada (ou uma URL com
// usuário e senha) iria parar no log.
export function findMailErrors(env: NodeJS.ProcessEnv): string[] {
    const driverError = findDriverError(env);
    const errors = driverError ? [driverError] : [];

    if (env.MAIL_DRIVER !== 'smtp' && env.NODE_ENV !== 'production') {
        return errors;
    }

    const missing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM_EMAIL', 'APP_WEB_URL']
        .filter(name => !env[name]?.trim());
    if (missing.length > 0) {
        errors.push(`Missing required environment variables for MAIL_DRIVER=smtp: ${missing.join(', ')}`);
    }

    // Os ausentes já estão na lista acima.
    const filled = (name: string) => (missing.includes(name) ? undefined : env[name]);
    const host = filled('SMTP_HOST');
    const email = filled('MAIL_FROM_EMAIL');
    const webUrl = filled('APP_WEB_URL');

    if (host && !isIP(host) && !/^[\w-]+(\.[\w-]+)*$/.test(host)) {
        errors.push('SMTP_HOST must be only a host name or IP address, without protocol, port or credentials');
    }

    try {
        parsePort('SMTP_PORT', env.SMTP_PORT, DEFAULT_SMTP_PORT);
    } catch (err) {
        errors.push((err as Error).message);
    }

    // \p{Cc} são os caracteres de controle. O domínio é uma sequência de partes separadas por um ponto.
    if (email && !/^[^\s\p{Cc}@<>",;:]+@[^\s\p{Cc}@<>",;:.]+(\.[^\s\p{Cc}@<>",;:.]+)+$/u.test(email)) {
        errors.push('MAIL_FROM_EMAIL must be only an email address (the sender name goes in MAIL_FROM_NAME)');
    }

    if (/\p{Cc}/u.test(env.MAIL_FROM_NAME || '')) {
        errors.push('MAIL_FROM_NAME must not have line breaks or other control characters');
    }

    const urlError = webUrl && findUrlError('APP_WEB_URL', webUrl, env);
    if (urlError) {
        errors.push(urlError);
    }

    return errors;
}

export function parseMailConfig(env: NodeJS.ProcessEnv): MailConfig {
    const errors = findMailErrors(env);
    if (errors.length > 0) {
        throw new Error(errors.join('\n'));
    }

    if (env.MAIL_DRIVER !== 'smtp') {
        return { driver: 'ethereal' };
    }

    // Preenchidas: conferidas acima.
    const { SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM_EMAIL, APP_WEB_URL } = env as Record<string, string>;

    return {
        driver: 'smtp',
        host: SMTP_HOST,
        port: parsePort('SMTP_PORT', env.SMTP_PORT, DEFAULT_SMTP_PORT),
        user: SMTP_USER,
        pass: SMTP_PASS,
        from: { name: env.MAIL_FROM_NAME?.trim() || DEFAULT_FROM_NAME, email: MAIL_FROM_EMAIL },
        insecureLink: isInsecureUrl(APP_WEB_URL),
    };
}
