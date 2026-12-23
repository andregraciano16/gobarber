import { injectable, inject } from 'tsyringe';

import User from '../infra/typeorm/entities/User';
import AppError from '../../../shared/error/AppError';
import EmailAlreadyInUseError from '../errors/EmailAlreadyInUseError';
import IUpdateUserDTO from '../dtos/IUpdateUserDTO';
import normalizeEmail from '../utils/normalizeEmail';
import { emailChangeByIp, oldPasswordByUser, passwordByIp } from '../utils/attempts';
import { createSessionToken } from '../utils/sessionToken';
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

interface IResponse {
    user: User;
    // Só quando a senha muda: as sessões abertas, inclusive a desta requisição, deixam de valer.
    token?: string;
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

    public async execute({ userId, name, email, password, oldPassword, ip }: IRequest): Promise<IResponse> {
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
            // Antes da consulta, e também para e-mail em uso: como no cadastro, a resposta revela se o
            // e-mail existe. Depois da senha, que tem o próprio limite para os erros.
            await this.attemptLimiter.hit(emailChangeByIp(ip));

            const userWithUpdateEmail = await this.userRepository.findByEmail(email);

            if (userWithUpdateEmail && userWithUpdateEmail.id !== user.id) {
                throw new EmailAlreadyInUseError();
            }
        }

        const newPasswordHash = password
            ? await this.hashProvider.generateHash(password)
            : undefined;

        const nameChanged = name !== user.name;
        const oldPasswordChecked = emailChanged || newPasswordHash !== undefined;
        const changes: IUpdateUserDTO = { name };

        if (emailChanged) {
            changes.email = email;
        }

        if (newPasswordHash) {
            changes.password = newPasswordHash;
        }

        // A senha atual pode ter mudado depois de conferida: nesse caso nada é gravado.
        const updatedUser = await this.userRepository.update(
            userId,
            changes,
            oldPasswordChecked ? user.password : undefined,
        );

        if (!updatedUser) {
            throw new AppError(oldPasswordChecked ? 'Old password does not match' : 'User not found');
        }

        // Links de redefinição já enviados (inclusive para o e-mail antigo) deixam de valer.
        if (oldPasswordChecked) {
            await this.userTokenRepository.deleteAllByUserId(user.id);
        }

        // Nome e foto aparecem na lista de prestadores e na agenda, que ficam em cache sem expirar.
        // Sem troca de e-mail ou senha limpa sempre: se o cache falhar depois do save, basta salvar de novo.
        if (nameChanged || !oldPasswordChecked) {
            const listsCleared = this.clearCachedLists();

            if (newPasswordHash) {
                // As sessões já caíram: um cache fora do ar não pode atrasar nem esconder o token novo.
                listsCleared.catch(err => {
                    console.error('Failed to clear the cached lists after a password change', err);
                });
            } else {
                await listsCleared;
            }
        }

        return {
            user: updatedUser,
            token: newPasswordHash && createSessionToken(user.id, newPasswordHash),
        };
    }

    private async clearCachedLists(): Promise<void> {
        await this.cacheProvider.invalidatePrefix('providers-list');
        await this.cacheProvider.invalidatePrefix('provider-appointments');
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
