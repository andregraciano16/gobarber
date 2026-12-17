import { injectable, inject } from 'tsyringe';

import User from '@modules/users/infra/typeorm/entities/User';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';
import { instanceToInstance } from 'class-transformer';

interface IRequest {
    userId: string;
}

@injectable()
class ListProviderService {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository,
        @inject('CacheProvider')
        private cacheProvider: ICacheProvider,
    ) { }

    public async execute({ userId }: IRequest): Promise<User[]> {
        let users = await this.cacheProvider.recover<User[]>(
            `providers-list:${userId}`,
        );
        if(!users) {
            users = await this.userRepository.findAllProviders({
                exceptUserId: userId,
            });
            await this.cacheProvider.save(`providers-list:${userId}`, instanceToInstance(users));
        }

        return users;
    }
}

export default ListProviderService;
