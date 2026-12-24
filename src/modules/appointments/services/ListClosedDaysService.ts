import { injectable, inject } from 'tsyringe';

import IAppointmentsRepository from '../repositories/IAppointmentsRepository';

interface IRequest {
    providerId: string;
    month: number;
    year: number;
}

@injectable()
class ListClosedDaysService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,
    ) { }

    public async execute({ providerId, month, year }: IRequest): Promise<string[]> {
        return this.appointmentsRepository.findClosedDaysInMonth({ providerId, month, year });
    }
}

export default ListClosedDaysService;
