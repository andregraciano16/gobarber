import { injectable, inject } from 'tsyringe';
import { format, startOfDay } from 'date-fns';

import IUserAppointmentDTO from '../dtos/IUserAppointmentDTO';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import { isCancelable } from '../utils/cancellationDeadline';

interface IRequest {
    userId: string;
    includeCanceled?: boolean;
}

@injectable()
class ListUserAppointmentsService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,
    ) { }

    public async execute({ userId, includeCanceled }: IRequest): Promise<IUserAppointmentDTO[]> {
        const now = Date.now();
        const appointments = await this.appointmentsRepository.findAllFromUserAfter(
            userId,
            new Date(now),
            includeCanceled ? startOfDay(now) : undefined,
        );

        return appointments.map(({ id, date, canceledAt, canceledByProvider, provider }) => ({
            id,
            date,
            local_date: format(date, 'yyyy-MM-dd'),
            time: format(date, 'HH:mm'),
            cancelable: !canceledAt && isCancelable(date, now),
            // O app anterior não conhece o campo: sem o parâmetro, a resposta não muda.
            ...(includeCanceled && { canceled_by_provider: canceledByProvider }),
            provider: provider
                ? { id: provider.id, name: provider.name, avatar_url: provider.avatarUrl }
                : null,
        }));
    }
}

export default ListUserAppointmentsService;
