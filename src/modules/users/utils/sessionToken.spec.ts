import { randomUUID } from 'crypto';
import { decode, JwtPayload } from 'jsonwebtoken';

import BCryptHashProvider from '../providers/HashProvider/implementation/BCryptHashProvider';
import { createSessionToken, isSessionActive, readSessionToken } from './sessionToken';

describe('sessionToken', () => {
    const userId = randomUUID();

    const isActive = (token: string, passwordHash: string) => {
        const session = readSessionToken(token);
        return session !== undefined && isSessionActive(session, passwordHash);
    };

    it('should carry only the user, the dates and a key that does not expose the hash', async () => {
        const hash = await new BCryptHashProvider().generateHash('123456');

        const payload = decode(createSessionToken(userId, hash)) as JwtPayload;

        expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'passwordKey', 'sub']);
        expect(payload.sub).toBe(userId);
        expect(payload.passwordKey).toMatch(/^[0-9a-f]{64}$/);
        expect(Number(payload.exp) - Number(payload.iat)).toBe(24 * 60 * 60);
        expect(JSON.stringify(payload)).not.toContain(hash);
        // Os 7 primeiros caracteres são só a versão e o custo do bcrypt.
        expect(JSON.stringify(payload)).not.toContain(hash.slice(7));
    });

    it('should give different keys to users with the same hash', () => {
        const keyOf = (id: string) => readSessionToken(createSessionToken(id, 'hash'))?.passwordKey;

        expect(keyOf(userId)).toBe(keyOf(userId));
        expect(keyOf(userId)).not.toBe(keyOf(randomUUID()));
    });

    it('should end the session even when the new password is the same', async () => {
        const hashProvider = new BCryptHashProvider();
        const before = await hashProvider.generateHash('123456');
        const after = await hashProvider.generateHash('123456');
        const token = createSessionToken(userId, before);

        expect(isActive(token, before)).toBe(true);
        expect(isActive(token, after)).toBe(false);
    });
});
