import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import PromoteProviderService from './PromoteProviderService';

describe('PromoteProviderService', () => {
    let fakeUsersRepository: FakeUsersRepository;
    let promoteProvider: PromoteProviderService;

    beforeEach(() => {
        fakeUsersRepository = new FakeUsersRepository();
        promoteProvider = new PromoteProviderService(fakeUsersRepository);
    });

    it('should promote only the user of the email, whatever the case, and tell when nothing changed', async () => {
        const { id } = await fakeUsersRepository.create({ name: 'Ana', email: 'ana@example.com', password: '123456' });
        await fakeUsersRepository.create({ name: 'Bia', email: 'bia@example.com', password: '123456' });

        await expect(promoteProvider.execute({ email: 'ANA@Example.com' })).resolves.toMatchObject({
            user: { id },
            changed: true,
        });
        await expect(promoteProvider.execute({ email: 'ana@example.com' })).resolves.toMatchObject({ changed: false });

        expect(await fakeUsersRepository.findAllProviders()).toMatchObject([{ id }]);
    });

    it('should refuse who deletes the account after the search', async () => {
        const user = await fakeUsersRepository.create({ name: 'Ana', email: 'ana@example.com', password: '123456' });
        fakeUsersRepository.deleteUser(user.id);
        jest.spyOn(fakeUsersRepository, 'findByEmail').mockResolvedValueOnce(user);

        await expect(promoteProvider.execute({ email: user.email })).rejects.toMatchObject({ statusCode: 404 });
    });

    it('should refuse an email without user', async () => {
        await expect(promoteProvider.execute({ email: 'ana@example.com' })).rejects.toMatchObject({ statusCode: 404 });
    });
});
