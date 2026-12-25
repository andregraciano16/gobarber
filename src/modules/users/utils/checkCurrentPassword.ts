import AppError from '@shared/error/AppError';
import IAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';
import User from '../infra/typeorm/entities/User';
import IHashProvider from '../providers/HashProvider/models/IHashProvider';
import { oldPasswordByUser, passwordByIp } from './attempts';

interface IRequest {
    attemptLimiter: IAttemptLimiterProvider;
    hashProvider: IHashProvider;
    user: User;
    password: string;
    ip: string | undefined;
}

// Os mesmos limites valem para tudo que pede a senha atual.
export default async function checkCurrentPassword({ attemptLimiter, hashProvider, user, password, ip }: IRequest): Promise<void> {
    const byUser = oldPasswordByUser(user.id);
    const byIp = passwordByIp(ip);

    // Reserva antes do hash, para tentativas simultâneas não passarem do limite.
    await attemptLimiter.reserve([byUser, byIp]);

    let passwordMatched: boolean;

    try {
        passwordMatched = await hashProvider.compareHash(password, user.password);
    } catch (err) {
        await attemptLimiter.release([byUser, byIp]);
        throw err;
    }

    if (!passwordMatched) {
        await attemptLimiter.fail([byUser, byIp]);
        throw new AppError('Old password does not match');
    }

    await attemptLimiter.clear([byUser]);
    await attemptLimiter.release([byIp]);
}
