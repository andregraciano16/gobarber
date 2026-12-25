import { injectable, inject } from 'tsyringe';

import AppError from '@shared/error/AppError';
import User from '@modules/users/infra/typeorm/entities/User';
import IUserRepository from '@modules/users/repositories/IUserRepository';

interface IRequest {
    email: string;
}

interface IResponse {
    user: User;
    // Falso quando já era barbeiro.
    changed: boolean;
}

@injectable()
class PromoteProviderService {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository,
    ) { }

    public async execute({ email }: IRequest): Promise<IResponse> {
        const user = await this.userRepository.findByEmail(email);

        // Também quando a conta é excluída depois da busca.
        if (!user || !(await this.userRepository.promoteToProvider(user.id))) {
            throw new AppError('User not found', 404);
        }

        return { user, changed: !user.isProvider };
    }
}

export default PromoteProviderService;
