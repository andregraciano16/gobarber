import { injectable, inject } from 'tsyringe';
import { format } from 'date-fns';

import IProviderAppointmentDTO from '../dtos/IProviderAppointmentDTO';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';

interface IRequest {
    providerId: string;
    day: number;
    month: number;
    year: number;
}

@injectable()
class ListProviderAppointmentsService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,
        @inject('CacheProvider')
        private cacheProvider: ICacheProvider,
    ) { }

    public async execute({ providerId, month, year, day }: IRequest): Promise<IProviderAppointmentDTO[]> {

        const cacheKey = providerAppointmentsCacheKey(providerId, { year, month, day });

        let providerAppointments = await this.cacheProvider.recover<IProviderAppointmentDTO[]>(cacheKey);

        if (!providerAppointments) {
            const appointments = await this.appointmentsRepository.findAllInDayFromProvider({
                providerId,
                month,
                year,
                day,
                includeCanceled: true,
            });

            providerAppointments = appointments.map(({ id, date, canceledAt, canceledByProvider, slotReleased, user }) => ({
                id,
                date,
                time: format(date, 'HH:mm'),
                canceled_at: canceledAt,
                canceled_by_provider: canceledByProvider,
                slot_released: slotReleased,
                user: user
                    ? { id: user.id, name: user.name, avatar_url: user.avatarUrl }
                    : null,
            }));

            await this.cacheProvider.save(cacheKey, providerAppointments);
        }

        return providerAppointments;
    }
}

export default ListProviderAppointmentsService;
