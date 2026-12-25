import { injectable, inject } from 'tsyringe';

import AppError from '@shared/error/AppError';
import User from '@modules/users/infra/typeorm/entities/User';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';

interface IRequest {
    email: string;
}

interface IResponse {
    user: User;
    // Falso quando já não era barbeiro ou quando os agendamentos impedem.
    changed: boolean;
    // Agendamentos futuros ativos: com algum, ele continua barbeiro.
    activeAppointments: number;
}

@injectable()
class RemoveProviderService {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository,

        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,
    ) { }

    public async execute({ email }: IRequest): Promise<IResponse> {
        const user = await this.userRepository.findByEmail(email);

        if (!user) {
            throw new AppError('User not found', 404);
        }

        if (!user.isProvider) {
            return { user, changed: false, activeAppointments: 0 };
        }

        const activeAppointments = await this.appointmentsRepository.removeProvider(user.id, new Date(Date.now()));

        if (activeAppointments === undefined) {
            throw new AppError('User not found', 404);
        }

        return { user, changed: activeAppointments === 0, activeAppointments };
    }
}

export default RemoveProviderService;
