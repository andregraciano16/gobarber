import { injectable, inject } from 'tsyringe';

import User from '../infra/typeorm/entities/User';
import AppError from '../../../shared/error/AppError';
import IUserRepository from '../repositories/IUserRepository';
import ISotrageProvider from '@shared/container/providers/StorageProvider/models/IStorageProvider';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';
import IImageProvider from '@shared/container/providers/ImageProvider/models/IImageProvider';

interface IRequest {
    userId: string;
    avatarFilename: string;
}

@injectable()
class UpdateUserServiceAvatar {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository,
        @inject('StorageProvider')
        private storageProvider: ISotrageProvider,
        @inject('ImageProvider')
        private imageProvider: IImageProvider,
        @inject('CacheProvider')
        private cacheProvider: ICacheProvider,
    ) {}

    public async execute({ userId, avatarFilename }: IRequest): Promise<User> {

        let user: User | undefined;
        let filename: string;

        try {
            user = await this.userRepository.findById(userId);

            if (!user) {
                throw new AppError(
                    'Only authencated users can change avatar. ',
                    401,
                );
            }

            // Remove EXIF/GPS/XMP antes de o arquivo chegar à pasta pública e
            // antes de apagar o avatar atual (imagem inválida não custa o avatar).
            await this.imageProvider.sanitize(avatarFilename);

            if (user.avatar) {
                await this.storageProvider.deleteFile(user.avatar);
            }

            filename = await this.storageProvider.saveFile(avatarFilename);
        } catch (error) {
            try {
                await this.storageProvider.discardTempFile(avatarFilename);
            } catch {
                // falha ao descartar não pode mascarar o erro original
            }

            throw error;
        }

        const updatedUser = await this.userRepository.update(userId, { avatar: filename });

        if (!updatedUser) {
            // O usuário foi apagado durante o envio: ninguém mais aponta para o arquivo novo.
            await this.storageProvider.deleteFile(filename);
            throw new AppError(
                'Only authencated users can change avatar. ',
                401,
            );
        }

        // Nome e foto aparecem na lista de prestadores e na agenda, que ficam em cache sem expirar.
        await this.cacheProvider.invalidatePrefix('providers-list');
        await this.cacheProvider.invalidatePrefix('provider-appointments');

        return updatedUser;
    }
}

export default UpdateUserServiceAvatar;
