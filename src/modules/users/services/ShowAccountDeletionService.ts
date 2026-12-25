import { injectable, inject } from 'tsyringe';

import IAppointmentsRepository from '@modules/appointments/repositories/IAppointmentsRepository';
import INextAppointmentsDTO from '@modules/appointments/dtos/INextAppointmentsDTO';

interface IRequest {
    userId: string;
}

@injectable()
class ShowAccountDeletionService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,
    ) { }

    // O que a exclusão cancelaria agora.
    public async execute({ userId }: IRequest): Promise<INextAppointmentsDTO> {
        return this.appointmentsRepository.countActiveAfter(userId, new Date(Date.now()));
    }
}

export default ShowAccountDeletionService;
