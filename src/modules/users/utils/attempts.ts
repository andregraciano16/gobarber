import { createHmac } from 'crypto';

import authConfig from '@config/auth';
import { IAttempt } from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';
import normalizeEmail from './normalizeEmail';
import normalizeIp from './normalizeIp';

// O e-mail nunca aparece legível nas chaves do Redis.
function emailKey(email: string, passwordHash = ''): string {
    return createHmac('sha256', authConfig.jwt.secret)
        .update(`attempts:${normalizeEmail(email)}\n${passwordHash}`)
        .digest('hex');
}

// O hash da senha atual faz parte da chave: trocar a senha libera a conta em todos os IPs,
// sem precisar saber quais estavam bloqueados.
export function loginByEmailAndIp(email: string, ip: string | undefined, passwordHash: string): IAttempt {
    return { rule: 'loginByEmailAndIp', key: `${emailKey(email, passwordHash)}:${normalizeIp(ip)}` };
}

export function loginByEmail(email: string): IAttempt {
    return { rule: 'loginByEmail', key: emailKey(email) };
}

export function passwordByIp(ip: string | undefined): IAttempt {
    return { rule: 'passwordByIp', key: normalizeIp(ip) };
}

export function oldPasswordByUser(userId: string): IAttempt {
    return { rule: 'oldPasswordByUser', key: userId };
}

export function forgotByEmail(email: string): IAttempt {
    return { rule: 'forgotByEmail', key: emailKey(email) };
}

export function forgotByIp(ip: string | undefined): IAttempt {
    return { rule: 'forgotByIp', key: normalizeIp(ip) };
}

export function signupByIp(ip: string | undefined): IAttempt {
    return { rule: 'signupByIp', key: normalizeIp(ip) };
}

export function emailChangeByIp(ip: string | undefined): IAttempt {
    return { rule: 'emailChangeByIp', key: normalizeIp(ip) };
}
