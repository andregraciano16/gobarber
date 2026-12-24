import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import ListProviderService from './ListProviderService';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeRedisClient from '@shared/container/providers/CacheProvider/fakes/FakeRedisClient';
import RedisCacheProvider from '@shared/container/providers/CacheProvider/implementations/RedisCacheProvider';

let fakeUsersRepository: FakeUsersRepository;
let listProvider: ListProviderService;
let fakeCacheProvider: FakeCacheProvider;

describe('ListProvider', () => {

    beforeEach(() => {
        fakeUsersRepository = new FakeUsersRepository();
        fakeCacheProvider = new FakeCacheProvider();
        listProvider = new ListProviderService(
            fakeUsersRepository,
            fakeCacheProvider,
        );
    });

    it('should be able to list providers', async () => {

        const user1 = await fakeUsersRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        const user2 = await fakeUsersRepository.create({
            name: 'John Trê',
            email: 'Johntre@exemple.com',
            password: '123456',
        });

        const loggedUser = await fakeUsersRepository.create({
            name: 'John Qua',
            email: 'Johnqua@exemple.com',
            password: '123456',
        });

        const providers = await listProvider.execute({
            userId: loggedUser.id,
        });

        expect(providers).toEqual([
            { id: user1.id, name: 'John Doe', avatar_url: null },
            { id: user2.id, name: 'John Trê', avatar_url: null },
        ]);

    });

    it('should return only public data, from the database and from the cache', async () => {
        const provider = await fakeUsersRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        await fakeUsersRepository.update(provider.id, { avatar: 'avatar.png' });
        provider.avatar = 'avatar.png';

        const findAllProviders = jest.spyOn(fakeUsersRepository, 'findAllProviders');
        const expected = [{ id: provider.id, name: 'John Doe', avatar_url: provider.avatarUrl }];

        expect(await listProvider.execute({ userId: 'logged-user' })).toEqual(expected);
        expect(await listProvider.execute({ userId: 'logged-user' })).toEqual(expected);
        expect(findAllProviders).toHaveBeenCalledTimes(1);
    });

    it('should ignore lists cached before the emails were hidden', async () => {
        await fakeCacheProvider.save('providers-list:logged-user', [
            { id: 'provider', name: 'John Doe', email: 'johndoe@exemple.com', avatar_url: null },
        ]);

        const providers = await listProvider.execute({ userId: 'logged-user' });

        expect(JSON.stringify(providers)).not.toContain('johndoe@exemple.com');
    });

    it('should list again after the providers cache is invalidated', async () => {
        expect(await listProvider.execute({ userId: 'logged-user' })).toEqual([]);

        const provider = await fakeUsersRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        await fakeCacheProvider.invalidatePrefix('providers-list');

        expect(await listProvider.execute({ userId: 'logged-user' })).toEqual([
            { id: provider.id, name: 'John Doe', avatar_url: null },
        ]);
    });

    it('should list from the database with Redis down', async () => {
        const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const client = new FakeRedisClient();
        const service = new ListProviderService(fakeUsersRepository, new RedisCacheProvider(client.asRedis()));
        client.disconnect();

        const provider = await fakeUsersRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        expect(await service.execute({ userId: 'logged-user' })).toEqual([
            { id: provider.id, name: 'John Doe', avatar_url: null },
        ]);
        log.mockRestore();
    });
})
