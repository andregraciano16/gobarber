import { addYears, format } from 'date-fns';
import { injectable, inject } from 'tsyringe';

import AppError from '@shared/error/AppError';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import INotificationRepository from '@modules/notifications/repositories/INotificationRepository';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';
import notifyCanceledByProvider from '../utils/notifyCanceledByProvider';
import { parseDay } from '../utils/day';

interface IRequest {
    providerId: string;
    day: string;
}

@injectable()
class CloseDayService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,

        @inject('NotificationRepository')
        private notificationRepository: INotificationRepository,

        @inject('CacheProvider')
        private cacheProvider: ICacheProvider,

        @inject('UserRepository')
        private userRepository: IUserRepository,
    ) { }

    public async execute({ providerId, day }: IRequest): Promise<void> {
        const now = Date.now();

        if (day < format(now, 'yyyy-MM-dd')) {
            throw new AppError('Past days cannot be closed');
        }

        // Sem um limite, uma conta poderia gravar milhões de dias.
        if (day > format(addYears(now, 1), 'yyyy-MM-dd')) {
            throw new AppError('Days can only be closed up to 1 year ahead');
        }

        const canceled = await this.appointmentsRepository.closeDay(providerId, day, new Date(now));

        // Mesmo sem cancelados: repetir o pedido corrige a agenda de um fechamento interrompido antes daqui.
        await this.cacheProvider.invalidate(providerAppointmentsCacheKey(providerId, parseDay(day)));

        // Um de cada vez: os avisos ficam na ordem dos horários e não ocupam várias conexões do banco.
        for (const { userId, date } of canceled) {
            await notifyCanceledByProvider({
                userRepository: this.userRepository,
                notificationRepository: this.notificationRepository,
                providerId,
                clientId: userId,
                date,
            });
        }
    }
}

export default CloseDayService;
