import { isInsecureUrl } from './url';

// Lista separada por vírgula. O navegador manda a origem sem caminho nem barra no fim: escrita de outro jeito,
// ela nunca seria reconhecida.
export function parseCorsOrigins(value: string | undefined, env: NodeJS.ProcessEnv): string[] {
    const origins = (value ?? '').split(',').map(origin => origin.trim()).filter(Boolean);
    const exact = (origin: string) =>
        /^https?:\/\//.test(origin) && !origin.includes('*') && URL.canParse(origin) && new URL(origin).origin === origin;

    if (!origins.every(exact)) {
        throw new Error('CORS_ORIGINS must be a comma-separated list of origins like https://example.com (no path, no *)');
    }
    if (env.NODE_ENV === 'production' && origins.some(isInsecureUrl)) {
        throw new Error('CORS_ORIGINS must use https when NODE_ENV is production (http only for a local network host)');
    }

    return origins;
}
