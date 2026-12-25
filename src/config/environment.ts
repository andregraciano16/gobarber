import { parseCorsOrigins } from './parsers/cors';
import { parseFlag } from './parsers/flag';
import { findMailErrors } from './parsers/mail';
import { parseHost } from './parsers/host';
import { parseHttpPort, parsePort } from './parsers/port';
import { parseTrustProxyHops } from './parsers/proxy';
import { parseRateLimitEnabled } from './parsers/rateLimit';
import { applyTimezone, parseTimezone } from './parsers/timezone';
import { findUrlError, isPrivateHost } from './parsers/url';

const MIN_SECRET_LENGTH = 32;
// Um valor sorteado passa com folga, mesmo em hexadecimal; um repetido, não.
const MIN_SECRET_CHARACTERS = 10;

const required = ['APP_SECRET', 'DB_USER', 'DB_PASS', 'DB_NAME'];
const requiredInProduction = ['APP_API_URL', 'DB_HOST', 'DB_PORT', 'REDIS_HOST', 'REDIS_PORT', 'TRUST_PROXY_HOPS'];

// Todos os problemas de configuração da API, de uma vez e sem mostrar nenhum valor (ele pode ser uma senha colada na
// variável errada). Só importe daqui os parsers: os módulos de config leem o ambiente ao carregar e falhariam no primeiro.
export default function findEnvironmentErrors(env: NodeJS.ProcessEnv): string[] {
    const production = env.NODE_ENV === 'production';
    const errors: string[] = [];
    const check = (parse: () => unknown) => {
        try {
            parse();
        } catch (err) {
            errors.push((err as Error).message);
        }
    };

    // Um "Production" passaria por desenvolvimento, sem nenhuma das exigências.
    if (env.NODE_ENV && !['development', 'test', 'production'].includes(env.NODE_ENV)) {
        errors.push('NODE_ENV must be production, development, test or empty, exactly as written here');
    }

    const missing = [...required, ...(production ? requiredInProduction : [])]
        .filter(name => !(production ? env[name]?.trim() : env[name]));
    if (missing.length > 0) {
        errors.push(`Missing required environment variables: ${missing.join(', ')}`);
    }

    check(() => parseHttpPort(env.PORT));
    check(() => parseHost(env.HOST));
    check(() => parseTrustProxyHops(env.TRUST_PROXY_HOPS));
    check(() => parseFlag('DB_SSL', env.DB_SSL));
    check(() => parseFlag('REDIS_TLS', env.REDIS_TLS));
    check(() => parseRateLimitEnabled(env));
    check(() => parseCorsOrigins(env.CORS_ORIGINS, env));
    // Aplica o fuso ao processo: só assim se descobre a grafia que o Node ignoraria.
    check(() => applyTimezone(parseTimezone(env.APP_TIMEZONE)));

    if (production) {
        const secret = env.APP_SECRET?.trim();
        if (secret && (secret.length < MIN_SECRET_LENGTH || new Set(secret).size < MIN_SECRET_CHARACTERS)) {
            errors.push(
                `APP_SECRET must be a random value with at least ${MIN_SECRET_LENGTH} characters, ${MIN_SECRET_CHARACTERS} of them different, when NODE_ENV is production`,
            );
        }

        const apiUrlError = env.APP_API_URL?.trim() && findUrlError('APP_API_URL', env.APP_API_URL, env);
        if (apiUrlError) {
            errors.push(apiUrlError);
        }

        check(() => parsePort('DB_PORT', env.DB_PORT, 5432));
        check(() => parsePort('REDIS_PORT', env.REDIS_PORT, 6379));
    }

    return [...errors, ...findMailErrors(env)];
}

// O que funciona, mas pode ser esquecimento. Também sem nenhum valor. Só com as variáveis já conferidas.
export function findEnvironmentWarnings(env: NodeJS.ProcessEnv): string[] {
    if (env.NODE_ENV !== 'production') {
        return ['Development mode (NODE_ENV is not production): do not expose this API to the internet.'];
    }

    const warnings: string[] = [];
    for (const [flag, host] of [['DB_SSL', 'DB_HOST'], ['REDIS_TLS', 'REDIS_HOST']]) {
        if (!parseFlag(flag, env[flag]) && !isPrivateHost(String(env[host]))) {
            warnings.push(`${flag} is off and ${host} does not look like a private address: data and password may travel unencrypted.`);
        }
    }
    if (!parseRateLimitEnabled(env)) {
        warnings.push('RATE_LIMIT_ENABLED is false: the global request limit is off.');
    }
    if (/^http:/i.test(String(env.APP_WEB_URL))) {
        warnings.push('APP_WEB_URL uses http: the password reset link can be read on the way.');
    }
    return warnings;
}
