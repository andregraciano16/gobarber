import AppError from '@shared/error/AppError';
import FakeUserRepository from '../repositories/fakes/FakeUsersRepository';
import CreateUserService from './CreateUserService';
import FakeHashProvider from '../providers/HashProvider/fakes/FakeHashProvider';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';

let fakeUserRepository: FakeUserRepository;
let fakeHashProvider: FakeHashProvider;
let createUser: CreateUserService;
let fakeCacheProvider: FakeCacheProvider;

describe('CreateUser', () => {

    beforeEach(() => {
        fakeUserRepository = new FakeUserRepository();
        fakeHashProvider = new FakeHashProvider();
        fakeCacheProvider = new FakeCacheProvider();
        createUser = new CreateUserService(
            fakeUserRepository,
            fakeHashProvider,
            fakeCacheProvider,

        );
    });

    it('should be able to create new user', async () => {

        const user = await createUser.execute({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        expect(user).toHaveProperty('id');

    });

    it('should be able to create new user with same email from another ', async () => {

        await createUser.execute({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        await expect(createUser.execute({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        })).rejects.toBeInstanceOf(AppError);

    });

    it('should store the email in lowercase', async () => {
        const user = await createUser.execute({
            name: 'John Doe',
            email: 'JohnDoe@Exemple.com',
            password: '123456',
        });

        expect(user.email).toBe('johndoe@exemple.com');
    });

    it('should not create a user whose email differs only by case', async () => {
        await createUser.execute({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        const create = jest.spyOn(fakeUserRepository, 'create');

        await expect(createUser.execute({
            name: 'Other',
            email: 'JohnDoe@Exemple.com',
            password: '123456',
        })).rejects.toMatchObject({ message: 'Email address already used. ', statusCode: 400 });
        expect(create).not.toHaveBeenCalled();
    });

    it('should create only one user when two requests race for the same email', async () => {
        const findByEmail = jest.spyOn(fakeUserRepository, 'findByEmail');
        const invalidatePrefix = jest.spyOn(fakeCacheProvider, 'invalidatePrefix');

        const results = await Promise.allSettled([
            createUser.execute({ name: 'John', email: 'johndoe@exemple.com', password: '123456' }),
            createUser.execute({ name: 'Other', email: 'JohnDoe@exemple.com', password: '123456' }),
        ]);

        // As duas passaram pela consulta prévia sem encontrar usuário.
        expect(await findByEmail.mock.results[0].value).toBeUndefined();
        expect(await findByEmail.mock.results[1].value).toBeUndefined();

        const refused = results.filter(result => result.status === 'rejected');
        expect(refused).toHaveLength(1);
        expect(refused[0].reason).toBeInstanceOf(AppError);
        expect(refused[0].reason).toMatchObject({
            message: 'Email address already used. ',
            statusCode: 400,
        });
        expect(invalidatePrefix).toHaveBeenCalledTimes(1);
    });

    it('should not hide other failures when creating the user', async () => {
        const failure = new Error('connection lost');
        jest.spyOn(fakeUserRepository, 'create').mockRejectedValueOnce(failure);

        await expect(createUser.execute({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        })).rejects.toBe(failure);
    });

})
