import { sign } from 'jsonwebtoken';
import { injectable, inject } from 'tsyringe';

import User from '../infra/typeorm/entities/User';
import authConfig from '../../../config/auth';
import AppError from '../../../shared/error/AppError';
import IAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';
import IUserRepository from '../repositories/IUserRepository';
import IHashPovider from '../providers/HashProvider/models/IHashProvider';
import { loginByEmail, loginByEmailAndIp, passwordByIp } from '../utils/attempts';
import unknownUserHash from '../utils/unknownUserHash';

interface IRequest {
    email: string;
    password: string;
    ip: string | undefined;
}

interface IResponse {
    user: User;
    token: string;
}

@injectable()
class AuthenticateUserService {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository,
        @inject('HashProvider')
        private hashPovider: IHashPovider,
        @inject('AttemptLimiterProvider')
        private attemptLimiter: IAttemptLimiterProvider,
    ) {}

    public async execute({ email, password, ip }: IRequest): Promise<IResponse> {

        const user = await this.userRepository.findByEmail(email);
        const passwordHash = user ? user.password : unknownUserHash;

        const byEmailAndIp = loginByEmailAndIp(email, ip, passwordHash);
        // A conta fica por último: quem já está barrado pelo IP não chega ao contador dela.
        const otherAttempts = [passwordByIp(ip), loginByEmail(email)];
        const attempts = [byEmailAndIp, ...otherAttempts];

        // Reserva antes do hash, para tentativas simultâneas não passarem do limite.
        await this.attemptLimiter.reserve(attempts);

        let passwordMatched: boolean;

        try {
            passwordMatched = await this.hashPovider.compareHash(password, passwordHash);
        } catch (err) {
            await this.attemptLimiter.release(attempts);
            throw err;
        }

        if (!user || !passwordMatched) {
            await this.attemptLimiter.fail(attempts);
            throw new AppError('Incorrect email/password combination', 401);
        }

        await this.attemptLimiter.clear([byEmailAndIp]);
        await this.attemptLimiter.release(otherAttempts);

        const { secret, expiresIn } = authConfig.jwt;

        const token = sign({}, secret, {
            algorithm: 'HS256',
            subject: user.id,
            expiresIn,
        });

        return {
            user,
            token,
        };
    }
}

export default AuthenticateUserService;
