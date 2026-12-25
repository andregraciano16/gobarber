import { injectable, inject } from 'tsyringe';

import AppError from '@shared/error/AppError';
import IAppointmentsRepository from '@modules/appointments/repositories/IAppointmentsRepository';
import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import notifyAccountDeleted from '@modules/appointments/utils/notifyAccountDeleted';
import IAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';
import IStorageProvider from '@shared/container/providers/StorageProvider/models/IStorageProvider';
import InvalidSessionError from '../errors/InvalidSessionError';
import IHashProvider from '../providers/HashProvider/models/IHashProvider';
import IUserRepository from '../repositories/IUserRepository';
import checkCurrentPassword from '../utils/checkCurrentPassword';
import deleteAvatarFile from '../utils/deleteAvatarFile';

interface IRequest {
    userId: string;
    password: string;
    ip: string | undefined;
}

@injectable()
class DeleteAccountService {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository,
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,
        @inject('NotificationRepository')
        private notificationRepository: INotificationRepository,
        @inject('HashProvider')
        private hashProvider: IHashProvider,
        @inject('StorageProvider')
        private storageProvider: IStorageProvider,
        @inject('CacheProvider')
        private cacheProvider: ICacheProvider,
        @inject('AttemptLimiterProvider')
        private attemptLimiter: IAttemptLimiterProvider,
    ) { }

    public async execute({ userId, password, ip }: IRequest): Promise<void> {
        const user = await this.userRepository.findById(userId);

        if (!user) {
            throw new InvalidSessionError();
        }

        const { attemptLimiter, hashProvider } = this;
        await checkCurrentPassword({ attemptLimiter, hashProvider, user, password, ip });

        const now = new Date(Date.now());
        const deleted = await this.appointmentsRepository.deleteUser(userId, user.password, now);

        if (!deleted) {
            // Depois de conferida, a senha mudou ou outro pedido excluiu a conta.
            throw (await this.userRepository.findById(userId))
                ? new AppError('Old password does not match')
                : new InvalidSessionError();
        }

        // Sem dados pessoais: serve para excluir a conta de novo se um backup a trouxer de volta.
        console.log(`Account deleted: ${userId} ${now.toISOString()}`);

        if (deleted.avatar) {
            await deleteAvatarFile(this.storageProvider, deleted.avatar);
        }

        // Todas as agendas: as dos dias passados também mostram o nome e a foto.
        await this.cacheProvider.invalidatePrefix('providers-list');
        await this.cacheProvider.invalidatePrefix('provider-appointments');

        await notifyAccountDeleted({
            notificationRepository: this.notificationRepository,
            userId,
            canceled: deleted.canceled,
        });
    }
}

export default DeleteAccountService;
