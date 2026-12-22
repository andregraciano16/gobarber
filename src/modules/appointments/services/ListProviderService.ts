import { injectable, inject } from 'tsyringe';

import IProviderDTO from '../dtos/IProviderDTO';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';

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

    public async execute({ userId }: IRequest): Promise<IProviderDTO[]> {
        // "public" separa das listas antigas do cache, que não expiram e contêm e-mails.
        const cacheKey = `providers-list:public:${userId}`;

        let providers = await this.cacheProvider.recover<IProviderDTO[]>(cacheKey);

        if (!providers) {
            const users = await this.userRepository.findAllProviders({
                exceptUserId: userId,
            });

            providers = users.map(user => ({
                id: user.id,
                name: user.name,
                avatar_url: user.avatarUrl,
            }));

            await this.cacheProvider.save(cacheKey, providers);
        }

        return providers;
    }
}

export default ListProviderService;
