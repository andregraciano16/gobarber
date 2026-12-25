import { parseFlag } from './flag';

// Sem a variável, o limite global vale em produção e não localmente.
export function parseRateLimitEnabled(env: NodeJS.ProcessEnv): boolean {
    const value = env.RATE_LIMIT_ENABLED;
    return value ? parseFlag('RATE_LIMIT_ENABLED', value) : env.NODE_ENV === 'production';
}
