import { injectable, inject } from 'tsyringe';

import IProviderDTO from '../dtos/IProviderDTO';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import ICacheProvider, { ListKey } from '@shared/container/providers/CacheProvider/models/ICacheProvider';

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
        // "v2" separa das listas de versões antigas, que trazem todos os usuários (e as mais velhas, os e-mails).
        const cacheKey: ListKey = `providers-list:v2:${userId}`;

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
