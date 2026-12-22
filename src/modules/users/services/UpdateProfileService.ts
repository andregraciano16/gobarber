import { injectable, inject } from 'tsyringe';

import User from '../infra/typeorm/entities/User';
import AppError from '../../../shared/error/AppError';
import EmailAlreadyInUseError from '../errors/EmailAlreadyInUseError';
import normalizeEmail from '../utils/normalizeEmail';
import { oldPasswordByUser, passwordByIp } from '../utils/attempts';
import IUserRepository from '../repositories/IUserRepository';
import IUserTokenRepository from '../repositories/IUserTokenRepository';
import IHashProvider from '../providers/HashProvider/models/IHashProvider';
import IAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';

interface IRequest {
    userId: string;
    name: string;
    email: string;
    oldPassword?: string;
    password?: string;
    ip: string | undefined;
}

@injectable()
class UpdateProfileService {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository,
        @inject('HashProvider')
        private hashProvider: IHashProvider,
        @inject('UserTokenRepository')
        private userTokenRepository: IUserTokenRepository,
        @inject('CacheProvider')
        private cacheProvider: ICacheProvider,
        @inject('AttemptLimiterProvider')
        private attemptLimiter: IAttemptLimiterProvider,
    ) { }

    public async execute({ userId, name, email, password, oldPassword, ip }: IRequest): Promise<User> {
        const user = await this.userRepository.findById(userId);

        if (!user) {
            throw new AppError('User not found')
        }

        const emailChanged = normalizeEmail(email) !== normalizeEmail(user.email);

        if (password && !oldPassword) {
            throw new AppError('You need to inform the old password to set a new password');
        }

        if (emailChanged && !oldPassword) {
            throw new AppError('You need to inform the old password to change the email');
        }

        if ((emailChanged || password) && oldPassword) {
            await this.checkOldPassword(user, oldPassword, ip);
        }

        if (emailChanged) {
            const userWithUpdateEmail = await this.userRepository.findByEmail(email);

            if (userWithUpdateEmail && userWithUpdateEmail.id !== user.id) {
                throw new EmailAlreadyInUseError();
            }
        }

        const newPasswordHash = password
            ? await this.hashProvider.generateHash(password)
            : undefined;

        const nameChanged = name !== user.name;

        user.name = name;
        user.email = email;

        if (newPasswordHash) {
            user.password = newPasswordHash;
        }

        const updatedUser = await this.userRepository.save(user);

        // Links de redefinição já enviados (inclusive para o e-mail antigo) deixam de valer.
        if (emailChanged || newPasswordHash) {
            await this.userTokenRepository.deleteAllByUserId(user.id);
        }

        // Nome e foto aparecem na lista de prestadores e na agenda, que ficam em cache sem expirar.
        // Sem troca de e-mail ou senha limpa sempre: se o cache falhar depois do save, basta salvar de novo.
        if (nameChanged || !(emailChanged || newPasswordHash)) {
            await this.cacheProvider.invalidatePrefix('providers-list');
            await this.cacheProvider.invalidatePrefix('provider-appointments');
        }

        return updatedUser;
    }

    private async checkOldPassword(user: User, oldPassword: string, ip: string | undefined): Promise<void> {
        const byUser = oldPasswordByUser(user.id);
        const byIp = passwordByIp(ip);

        // Reserva antes do hash, para tentativas simultâneas não passarem do limite.
        await this.attemptLimiter.reserve([byUser, byIp]);

        let passwordMatched: boolean;

        try {
            passwordMatched = await this.hashProvider.compareHash(oldPassword, user.password);
        } catch (err) {
            await this.attemptLimiter.release([byUser, byIp]);
            throw err;
        }

        if (!passwordMatched) {
            await this.attemptLimiter.fail([byUser, byIp]);
            throw new AppError('Old password does not match');
        }

        await this.attemptLimiter.clear([byUser]);
        await this.attemptLimiter.release([byIp]);
    }
}

export default UpdateProfileService;
