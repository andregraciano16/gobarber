import AppError from '@shared/error/AppError';
import FakeUserRepository from '../repositories/fakes/FakeUsersRepository';
import CreateUserService from './CreateUserService';
import FakeHashProvider from '../providers/HashProvider/fakes/FakeHashProvider';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';

let fakeUserRepository: FakeUserRepository;
let fakeHashProvider: FakeHashProvider;
let createUser: CreateUserService;
let fakeCacheProvider: FakeCacheProvider;
let fakeAttemptLimiter: FakeAttemptLimiterProvider;

const ip = '203.0.113.1';

describe('CreateUser', () => {

    beforeEach(() => {
        fakeUserRepository = new FakeUserRepository();
        fakeHashProvider = new FakeHashProvider();
        fakeCacheProvider = new FakeCacheProvider();
        fakeAttemptLimiter = new FakeAttemptLimiterProvider();
        createUser = new CreateUserService(
            fakeUserRepository,
            fakeHashProvider,
            fakeCacheProvider,
            fakeAttemptLimiter,
        );
    });

    it('should be able to create new user', async () => {

        const user = await createUser.execute({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
            ip,
        });

        expect(user).toHaveProperty('id');

    });

    it('should be able to create new user with same email from another ', async () => {

        await createUser.execute({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
            ip,
        });

        await expect(createUser.execute({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
            ip,
        })).rejects.toBeInstanceOf(AppError);

    });

    it('should store the email in lowercase', async () => {
        const user = await createUser.execute({
            name: 'John Doe',
            email: 'JohnDoe@Exemple.com',
            password: '123456',
            ip,
        });

        expect(user.email).toBe('johndoe@exemple.com');
    });

    it('should not create a user whose email differs only by case', async () => {
        await createUser.execute({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
            ip,
        });
        const create = jest.spyOn(fakeUserRepository, 'create');

        await expect(createUser.execute({
            name: 'Other',
            email: 'JohnDoe@Exemple.com',
            password: '123456',
            ip,
        })).rejects.toMatchObject({ message: 'Email address already used. ', statusCode: 400 });
        expect(create).not.toHaveBeenCalled();
    });

    it('should create only one user when two requests race for the same email', async () => {
        const findByEmail = jest.spyOn(fakeUserRepository, 'findByEmail');
        const invalidatePrefix = jest.spyOn(fakeCacheProvider, 'invalidatePrefix');

        const results = await Promise.allSettled([
            createUser.execute({ name: 'John', email: 'johndoe@exemple.com', password: '123456', ip }),
            createUser.execute({ name: 'Other', email: 'JohnDoe@exemple.com', password: '123456', ip }),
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
            ip,
        })).rejects.toBe(failure);
    });

    describe('attempt limits', () => {
        const blocked = { message: 'Too many attempts', statusCode: 429, retryAfter: 60 * 60 };
        const signup = (email: string, from = ip) =>
            createUser.execute({ name: 'John Doe', email, password: '123456', ip: from });
        const exhaust = async () => {
            for (let index = 0; index < 20; index += 1) {
                await signup(`user${index}@exemple.com`);
            }
        };

        beforeEach(() => {
            jest.useFakeTimers({ now: new Date('2020-05-10T12:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
        });

        afterEach(() => {
            jest.useRealTimers();
        });

        it('should refuse the 21st request of the IP until the end of the window', async () => {
            await exhaust();

            await expect(signup('last@exemple.com')).rejects.toMatchObject(blocked);

            jest.setSystemTime(Date.now() + 60 * 60 * 1000);
            await expect(signup('last@exemple.com')).resolves.toHaveProperty('id');
        });

        it('should count each IP separately', async () => {
            await exhaust();

            await expect(signup('last@exemple.com', '203.0.113.2')).resolves.toHaveProperty('id');
            await expect(signup('other@exemple.com')).rejects.toMatchObject(blocked);
        });

        it('should count requests refused for an email already used', async () => {
            await signup('johndoe@exemple.com');
            for (let index = 1; index < 20; index += 1) {
                await expect(signup('johndoe@exemple.com'))
                    .rejects.toMatchObject({ message: 'Email address already used. ', statusCode: 400 });
            }

            await expect(signup('other@exemple.com')).rejects.toMatchObject(blocked);
        });

        it('should answer the same, without the database nor the hash, when blocked', async () => {
            await exhaust();
            const findByEmail = jest.spyOn(fakeUserRepository, 'findByEmail');
            const create = jest.spyOn(fakeUserRepository, 'create');
            const generateHash = jest.spyOn(fakeHashProvider, 'generateHash');

            const existing = await signup('user0@exemple.com').catch(err => err);
            const unknown = await signup('unknown@exemple.com').catch(err => err);

            expect(existing).toMatchObject(blocked);
            expect({ ...unknown }).toEqual({ ...existing });
            expect(findByEmail).not.toHaveBeenCalled();
            expect(create).not.toHaveBeenCalled();
            expect(generateHash).not.toHaveBeenCalled();
        });
    });

})
