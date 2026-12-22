import AppError from '@shared/error/AppError';
import { injectable, inject } from 'tsyringe';
import { isAfter, addHours } from 'date-fns';

import IUserRepository from '../repositories/IUserRepository';
import IUserTokenRepository from '../repositories/IUserTokenRepository';
import IHashProvider from '../providers/HashProvider/models/IHashProvider';
import IAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';
import { loginByEmail, oldPasswordByUser } from '../utils/attempts';

interface IRequest {
    token: string;
    password: string;
}

@injectable()
class ResetPasswordService {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository,

        @inject('UserTokenRepository')
        private userTokenRepository: IUserTokenRepository,

        @inject('HashProvider')
        private hashProvider: IHashProvider,

        @inject('AttemptLimiterProvider')
        private attemptLimiter: IAttemptLimiterProvider,
    ) {}

    public async execute( { token, password }: IRequest): Promise<void> {
        const userToken = await this.userTokenRepository.findByToken(token);

        if(!userToken) {
            throw new AppError('User token does not exists');
        }

        const user = await this.userRepository.findById(userToken.userId);

        if(!user) {
            throw new AppError('User does not exists');
        }

        const tokenCreateAt = userToken.createdAt;
        const compareDate = addHours(tokenCreateAt, 2);

        if (isAfter(Date.now(), compareDate)) {
            throw new AppError('Token expired');
        }

        const newPasswordHash = await this.hashProvider.generateHash(password);

        // O link vale uma vez só, e deixa de valer se a senha mudou desde que ele foi conferido.
        const passwordChanged = await this.userTokenRepository.consume(userToken)
            && await this.userRepository.update(user.id, { password: newPasswordHash }, user.password);

        if (!passwordChanged) {
            throw new AppError('User token does not exists');
        }

        // Quem provou ser dono do e-mail volta a entrar na hora, de qualquer IP: o limite por e-mail
        // e IP já foi solto pela troca da senha (veja loginByEmailAndIp). O limite por IP continua.
        await this.attemptLimiter.clear([loginByEmail(user.email), oldPasswordByUser(user.id)]);
    }
}

export default ResetPasswordService;
