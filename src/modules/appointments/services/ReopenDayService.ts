import { injectable, inject } from 'tsyringe';

import IAppointmentsRepository from '../repositories/IAppointmentsRepository';

interface IRequest {
    providerId: string;
    day: string;
}

@injectable()
class ReopenDayService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,
    ) { }

    public async execute({ providerId, day }: IRequest): Promise<void> {
        await this.appointmentsRepository.reopenDay(providerId, day);
    }
}

export default ReopenDayService;
