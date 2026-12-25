import { injectable, inject } from 'tsyringe';

import User from '../infra/typeorm/entities/User';
import InvalidSessionError from '../errors/InvalidSessionError';
import IUserRepository from '../repositories/IUserRepository';

interface IRequest {
    userId: string;
}

@injectable()
class ShowProfileService {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository
    ) { }

    public async execute({ userId }: IRequest): Promise<User> {
        const user = await this.userRepository.findById(userId);

        if (!user) {
            throw new InvalidSessionError();
        }

        delete (user as { password?: string }).password;

        return user;
    }
}

export default ShowProfileService;
