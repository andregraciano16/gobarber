import { createHmac, timingSafeEqual } from 'crypto';
import { sign, verify } from 'jsonwebtoken';

import authConfig from '@config/auth';

interface ISession {
    userId: string;
    passwordKey: string;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Muda sempre que a senha é trocada ou redefinida (mesmo que por uma igual, pois o salt é novo).
// O payload do JWT é legível por quem o tem: o hash da senha nunca vai nele, só este HMAC.
function createPasswordKey(userId: string, passwordHash: string): string {
    return createHmac('sha256', authConfig.jwt.secret)
        .update(`session:${userId}\n${passwordHash}`)
        .digest('hex');
}

export function createSessionToken(userId: string, passwordHash: string): string {
    const { secret, expiresIn } = authConfig.jwt;

    return sign({ passwordKey: createPasswordKey(userId, passwordHash) }, secret, {
        algorithm: 'HS256',
        subject: userId,
        expiresIn,
    });
}

// Confere só o que não depende do banco; undefined quando o token não serve.
export function readSessionToken(token: string): ISession | undefined {
    try {
        const decoded = verify(token, authConfig.jwt.secret, {
            algorithms: ['HS256'],
        });

        if (typeof decoded === 'string') {
            return undefined;
        }

        const { sub, passwordKey } = decoded;

        // Um id fora do formato faria a consulta ao Postgres falhar; sem passwordKey, o token é de
        // antes de as sessões serem encerradas na troca de senha.
        if (typeof sub !== 'string' || !UUID.test(sub) || typeof passwordKey !== 'string') {
            return undefined;
        }

        return { userId: sub, passwordKey };
    } catch {
        return undefined;
    }
}

export function isSessionActive({ userId, passwordKey }: ISession, passwordHash: string): boolean {
    const received = Buffer.from(passwordKey);
    const expected = Buffer.from(createPasswordKey(userId, passwordHash));

    return received.length === expected.length && timingSafeEqual(received, expected);
}
