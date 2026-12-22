import { injectable, inject } from 'tsyringe';

import User from '../infra/typeorm/entities/User';
import AppError from '../../../shared/error/AppError';
import EmailAlreadyInUseError from '../errors/EmailAlreadyInUseError';
import normalizeEmail from '../utils/normalizeEmail';
import IUserRepository from '../repositories/IUserRepository';
import IUserTokenRepository from '../repositories/IUserTokenRepository';
import IHashProvider from '../providers/HashProvider/models/IHashProvider';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';

interface IRequest {
    userId: string;
    name: string;
    email: string;
    oldPassword?: string;
    password?: string;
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
    ) { }

    public async execute({ userId, name, email, password, oldPassword }: IRequest): Promise<User> {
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
            const checkOldPassword = await this.hashProvider.compareHash(
                oldPassword,
                user.password
            );

            if (!checkOldPassword) {
                throw new AppError('Old password does not match');
            }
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
}

export default UpdateProfileService;
