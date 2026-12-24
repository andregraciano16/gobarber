import { injectable, inject } from 'tsyringe';
import { format } from 'date-fns';

import IUserAppointmentDTO from '../dtos/IUserAppointmentDTO';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import { isCancelable } from '../utils/cancellationDeadline';

interface IRequest {
    userId: string;
}

@injectable()
class ListUserAppointmentsService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,
    ) { }

    public async execute({ userId }: IRequest): Promise<IUserAppointmentDTO[]> {
        const now = Date.now();
        const appointments = await this.appointmentsRepository.findAllFromUserAfter(userId, new Date(now));

        return appointments.map(({ id, date, provider }) => ({
            id,
            date,
            local_date: format(date, 'yyyy-MM-dd'),
            time: format(date, 'HH:mm'),
            cancelable: isCancelable(date, now),
            provider: provider
                ? { id: provider.id, name: provider.name, avatar_url: provider.avatarUrl }
                : null,
        }));
    }
}

export default ListUserAppointmentsService;
