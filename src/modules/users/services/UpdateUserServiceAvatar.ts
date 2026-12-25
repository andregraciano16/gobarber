import { injectable, inject } from 'tsyringe';

import User from '../infra/typeorm/entities/User';
import AppError from '../../../shared/error/AppError';
import IUserRepository from '../repositories/IUserRepository';
import deleteAvatarFile from '../utils/deleteAvatarFile';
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

        let filename: string;

        try {
            if (!(await this.userRepository.findById(userId))) {
                throw new AppError(
                    'Only authencated users can change avatar. ',
                    401,
                );
            }

            // Remove EXIF/GPS/XMP antes de o arquivo chegar à pasta pública.
            await this.imageProvider.sanitize(avatarFilename);

            filename = await this.storageProvider.saveFile(avatarFilename);
        } catch (error) {
            try {
                await this.storageProvider.discardTempFile(avatarFilename);
            } catch {
                // falha ao descartar não pode mascarar o erro original
            }

            throw error;
        }

        const updated = await this.userRepository.updateAvatar(userId, filename);

        if (!updated) {
            // A conta foi excluída durante o envio: ninguém aponta para o arquivo novo.
            await deleteAvatarFile(this.storageProvider, filename);
            throw new AppError(
                'Only authencated users can change avatar. ',
                401,
            );
        }

        // Só agora: uma falha antes daqui não custa o avatar atual.
        if (updated.previousAvatar) {
            await deleteAvatarFile(this.storageProvider, updated.previousAvatar);
        }

        // Nome e foto aparecem na lista de prestadores e na agenda, que ficam em cache.
        await this.cacheProvider.invalidatePrefix('providers-list');
        await this.cacheProvider.invalidatePrefix('provider-appointments');

        return updated.user;
    }
}

export default UpdateUserServiceAvatar;
