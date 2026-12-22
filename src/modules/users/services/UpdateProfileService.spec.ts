import AppError from '@shared/error/AppError';
import providerAppointmentsCacheKey from '@modules/appointments/utils/providerAppointmentsCacheKey';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import FakeHashProvider from '../providers/HashProvider/fakes/FakeHashProvider';
import FakeUserRepository from '../repositories/fakes/FakeUsersRepository';
import FakeUserTokenRepository from '../repositories/fakes/FakeUserTokenRepository';
import UpdateProfileService from './UpdateProfileService';
import AuthenticateUserService from './AuthenticateUserService';

const ip = '203.0.113.1';

let fakeUserRepository: FakeUserRepository;
let fakeHashProvider: FakeHashProvider;
let fakeUserTokenRepository: FakeUserTokenRepository;
let fakeCacheProvider: FakeCacheProvider;
let fakeAttemptLimiter: FakeAttemptLimiterProvider;
let updateProfile: UpdateProfileService;

describe('UpdateProfile', () => {

    beforeEach(() => {
        fakeUserRepository = new FakeUserRepository();
        fakeHashProvider = new FakeHashProvider();
        fakeUserTokenRepository = new FakeUserTokenRepository();
        fakeCacheProvider = new FakeCacheProvider();
        fakeAttemptLimiter = new FakeAttemptLimiterProvider();

        updateProfile = new UpdateProfileService(
            fakeUserRepository,
            fakeHashProvider,
            fakeUserTokenRepository,
            fakeCacheProvider,
            fakeAttemptLimiter,
        );
    });

    it.each([
        ['clear', 'the name changes', { name: 'John Trê' }, null],
        ['clear', 'the same profile is saved again', { name: 'John Doe' }, null],
        ['clear', 'name and password change', { name: 'John Trê', oldPassword: '123456', password: '123123' }, null],
        ['keep', 'only the password changes', { name: 'John Doe', oldPassword: '123456', password: '123123' }, []],
    ])('shold %s the cached lists when %s', async (_, __, changes, cached) => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        const agendaKey = providerAppointmentsCacheKey('someone', { year: 2020, month: 5, day: 20 });
        await fakeCacheProvider.save('providers-list:public:someone', []);
        await fakeCacheProvider.save(agendaKey, []);

        await updateProfile.execute({ userId: user.id, ip, email: user.email, ...changes });

        expect(await fakeCacheProvider.recover('providers-list:public:someone')).toEqual(cached);
        expect(await fakeCacheProvider.recover(agendaKey)).toEqual(cached);
    });

    describe('password reset links', () => {
        const createUser = (email: string) => fakeUserRepository.create({
            name: 'John Doe',
            email,
            password: '123456',
        });

        it.each([
            ['email', { email: 'johntre@exemple.com' }],
            ['password', { email: 'johndoe@exemple.com', password: '123123' }],
        ])('shold cancel all links of the user, and only theirs, when the %s changes', async (_, changes) => {
            const user = await createUser('johndoe@exemple.com');
            const other = await createUser('other@exemple.com');
            const first = await fakeUserTokenRepository.generate(user.id);
            const second = await fakeUserTokenRepository.generate(user.id);
            const fromOther = await fakeUserTokenRepository.generate(other.id);

            await updateProfile.execute({
                userId: user.id,
                ip,
                name: 'John Doe',
                oldPassword: '123456',
                ...changes,
            });

            expect(await fakeUserTokenRepository.findByToken(first.token)).toBeUndefined();
            expect(await fakeUserTokenRepository.findByToken(second.token)).toBeUndefined();
            expect(await fakeUserTokenRepository.findByToken(fromOther.token)).toBeDefined();
        });

        it.each([
            ['only the name changes', { email: 'johndoe@exemple.com' }],
            ['only the email case changes', { email: 'JohnDoe@Exemple.com' }],
        ])('shold keep the links when %s', async (_, changes) => {
            const user = await createUser('johndoe@exemple.com');
            const { token } = await fakeUserTokenRepository.generate(user.id);

            await updateProfile.execute({ userId: user.id, ip, name: 'John Trê', ...changes });

            expect(await fakeUserTokenRepository.findByToken(token)).toBeDefined();
        });

        it('shold keep the links when the change is not saved', async () => {
            const user = await createUser('johndoe@exemple.com');
            const { token } = await fakeUserTokenRepository.generate(user.id);
            jest.spyOn(fakeUserRepository, 'save').mockRejectedValueOnce(new Error('database error'));

            await expect(updateProfile.execute({
                userId: user.id,
                ip,
                name: 'John Doe',
                email: 'johntre@exemple.com',
                oldPassword: '123456',
            })).rejects.toThrow('database error');

            expect(await fakeUserTokenRepository.findByToken(token)).toBeDefined();
        });

        it('shold keep the links when the change is refused', async () => {
            const user = await createUser('johndoe@exemple.com');
            const { token } = await fakeUserTokenRepository.generate(user.id);

            await expect(updateProfile.execute({
                userId: user.id,
                ip,
                name: 'John Doe',
                email: 'johntre@exemple.com',
                oldPassword: 'wrong-old-password',
            })).rejects.toBeInstanceOf(AppError);

            expect(await fakeUserTokenRepository.findByToken(token)).toBeDefined();
        });
    });

    it('shold be able update the profile', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const updatedUser = await updateProfile.execute({
            userId: user.id,
            ip,
            name: 'John Trê',
            email: 'johntre@exemple.com',
            oldPassword: '123456',
        });

        expect(updatedUser.name).toBe('John Trê');
        expect(updatedUser.email).toBe('johntre@exemple.com');
        expect(updatedUser.password).toBe('123456');
    });

    it('shold be able to update only the name without password', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const updatedUser = await updateProfile.execute({
            userId: user.id,
            ip,
            name: 'John Trê',
            email: 'johndoe@exemple.com',
        });

        expect(updatedUser.name).toBe('John Trê');
        expect(updatedUser.email).toBe('johndoe@exemple.com');
        expect(updatedUser.password).toBe('123456');
    });

    it('shold ignore old password when nothing sensitive changes', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const updatedUser = await updateProfile.execute({
            userId: user.id,
            ip,
            name: 'John Trê',
            email: 'johndoe@exemple.com',
            oldPassword: 'wrong-old-password',
        });

        expect(updatedUser.name).toBe('John Trê');
    });

    it('shold not be able to change the email without old password', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        const save = jest.spyOn(fakeUserRepository, 'save');

        await expect(
            updateProfile.execute({
                userId: user.id,
                ip,
                name: 'Changed',
                email: 'johntre@exemple.com',
            }),
        ).rejects.toMatchObject({
            message: 'You need to inform the old password to change the email',
            statusCode: 400,
        });

        const stored = await fakeUserRepository.findById(user.id);
        expect(save).not.toHaveBeenCalled();
        expect(stored?.name).toBe('John Doe');
        expect(stored?.email).toBe('johndoe@exemple.com');
    });

    it('shold not be able to change the email with wrong old password', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        const save = jest.spyOn(fakeUserRepository, 'save');

        await expect(
            updateProfile.execute({
                userId: user.id,
                ip,
                name: 'Changed',
                email: 'johntre@exemple.com',
                oldPassword: 'wrong-old-password',
            }),
        ).rejects.toMatchObject({ message: 'Old password does not match' });

        const stored = await fakeUserRepository.findById(user.id);
        expect(save).not.toHaveBeenCalled();
        expect(stored?.name).toBe('John Doe');
        expect(stored?.email).toBe('johndoe@exemple.com');
        expect(stored?.password).toBe('123456');
    });

    it('shold be able to change the email with right old password and keep the password', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const updatedUser = await updateProfile.execute({
            userId: user.id,
            ip,
            name: 'John Doe',
            email: 'johntre@exemple.com',
            oldPassword: '123456',
        });

        expect(updatedUser.email).toBe('johntre@exemple.com');
        expect(updatedUser.password).toBe('123456');
    });

    it('shold be able to change email and password together', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const updatedUser = await updateProfile.execute({
            userId: user.id,
            ip,
            name: 'John Doe',
            email: 'johntre@exemple.com',
            oldPassword: '123456',
            password: '123123',
        });

        expect(updatedUser.email).toBe('johntre@exemple.com');
        expect(updatedUser.password).toBe('123123');
    });

    it('shold not be able to change to another user email', async () => {
        await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const user = await fakeUserRepository.create({
            name: 'Test',
            email: 'test@exemple.com',
            password: '123456',
        });
        const save = jest.spyOn(fakeUserRepository, 'save');

        await expect(
            updateProfile.execute({
                userId: user.id,
                ip,
                name: 'John Doe',
                email: 'johndoe@exemple.com',
                oldPassword: '123456',
            }),
        ).rejects.toMatchObject({ message: 'Email already in use' });

        const stored = await fakeUserRepository.findById(user.id);
        expect(save).not.toHaveBeenCalled();
        expect(stored?.name).toBe('Test');
        expect(stored?.email).toBe('test@exemple.com');
    });

    it('shold return the password error, not email in use, when old password is missing', async () => {
        await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const user = await fakeUserRepository.create({
            name: 'Test',
            email: 'test@exemple.com',
            password: '123456',
        });

        await expect(
            updateProfile.execute({
                userId: user.id,
                ip,
                name: 'Test',
                email: 'johndoe@exemple.com',
            }),
        ).rejects.toMatchObject({
            message: 'You need to inform the old password to change the email',
        });
    });

    it('shold return the password error, not email in use, when old password is wrong', async () => {
        await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const user = await fakeUserRepository.create({
            name: 'Test',
            email: 'test@exemple.com',
            password: '123456',
        });

        await expect(
            updateProfile.execute({
                userId: user.id,
                ip,
                name: 'Test',
                email: 'johndoe@exemple.com',
                oldPassword: 'wrong-old-password',
            }),
        ).rejects.toMatchObject({ message: 'Old password does not match' });
    });

    it('shold not require the old password when only the email case changes', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const updatedUser = await updateProfile.execute({
            userId: user.id,
            ip,
            name: 'John Trê',
            email: 'JohnDoe@Exemple.com',
        });

        expect(updatedUser.name).toBe('John Trê');
        expect(updatedUser.email).toBe('johndoe@exemple.com');
    });

    it('shold not require the old password when the stored email still has uppercase letters', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        user.email = 'JohnDoe@exemple.com';

        const updatedUser = await updateProfile.execute({
            userId: user.id,
            ip,
            name: 'John Doe',
            email: 'johndoe@exemple.com',
        });

        expect(updatedUser.email).toBe('johndoe@exemple.com');
    });

    it('shold store the new email in lowercase', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const updatedUser = await updateProfile.execute({
            userId: user.id,
            ip,
            name: 'John Doe',
            email: 'JohnTre@Exemple.com',
            oldPassword: '123456',
        });

        expect(updatedUser.email).toBe('johntre@exemple.com');
    });

    it('shold not be able to change to another user email that differs only by case', async () => {
        await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        const user = await fakeUserRepository.create({
            name: 'Test',
            email: 'test@exemple.com',
            password: '123456',
        });
        const save = jest.spyOn(fakeUserRepository, 'save');

        await expect(
            updateProfile.execute({
                userId: user.id,
                ip,
                name: 'Changed',
                email: 'JohnDoe@Exemple.com',
                oldPassword: '123456',
            }),
        ).rejects.toMatchObject({ message: 'Email already in use', statusCode: 400 });

        const stored = await fakeUserRepository.findById(user.id);
        expect(save).not.toHaveBeenCalled();
        expect(stored?.name).toBe('Test');
        expect(stored?.email).toBe('test@exemple.com');
    });

    it('shold return email in use when another request takes the email after the check', async () => {
        const user = await fakeUserRepository.create({
            name: 'Test',
            email: 'test@exemple.com',
            password: '123456',
        });
        await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        jest.spyOn(fakeUserRepository, 'findByEmail').mockResolvedValueOnce(undefined);

        const promise = updateProfile.execute({
            userId: user.id,
            ip,
            name: 'Test',
            email: 'johndoe@exemple.com',
            oldPassword: '123456',
        });

        await expect(promise).rejects.toBeInstanceOf(AppError);
        await expect(promise).rejects.toMatchObject({
            message: 'Email already in use',
            statusCode: 400,
        });
    });

    it('shold not change anything when the new email is in use, even if the password is right', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        await fakeUserRepository.create({
            name: 'Other',
            email: 'other@exemple.com',
            password: 'abcdef',
        });
        const save = jest.spyOn(fakeUserRepository, 'save');

        await expect(
            updateProfile.execute({
                userId: user.id,
                ip,
                name: 'Changed',
                email: 'other@exemple.com',
                oldPassword: '123456',
                password: '654321',
            }),
        ).rejects.toMatchObject({ message: 'Email already in use' });

        const stored = await fakeUserRepository.findById(user.id);
        expect(save).not.toHaveBeenCalled();
        expect(stored?.name).toBe('John Doe');
        expect(stored?.email).toBe('johndoe@exemple.com');
        expect(stored?.password).toBe('123456');
    });

    it('shold be able to update the password', async () => {

        const user = await fakeUserRepository.create({
            name: 'Test',
            email: 'test@exemple.com',
            password: '123456',
        });

        const updateUser = await updateProfile.execute({
            userId: user.id,
            ip,
            name: 'John Doe',
            email: 'test@exemple.com',
            oldPassword: '123456',
            password: '123123',
        });

        expect(updateUser.password).toBe('123123');
    });

    it('shold not be able to update the password without old password', async () => {

        const user = await fakeUserRepository.create({
            name: 'Test',
            email: 'test@exemple.com',
            password: '123456',
        });
        const save = jest.spyOn(fakeUserRepository, 'save');

        await expect(
            updateProfile.execute({
                userId: user.id,
                ip,
                name: 'John Doe',
                email: 'test@exemple.com',
                password: '123123',
            }),
        ).rejects.toMatchObject({
            message: 'You need to inform the old password to set a new password',
        });

        const stored = await fakeUserRepository.findById(user.id);
        expect(save).not.toHaveBeenCalled();
        expect(stored?.name).toBe('Test');
        expect(stored?.password).toBe('123456');
    });

    it('shold not be able to update the password with wrong old password', async () => {

        const user = await fakeUserRepository.create({
            name: 'Test',
            email: 'test@exemple.com',
            password: '123456',
        });
        const save = jest.spyOn(fakeUserRepository, 'save');

        await expect(
            updateProfile.execute({
                userId: user.id,
                ip,
                name: 'John Doe',
                email: 'test@exemple.com',
                oldPassword: 'wrong-old-password',
                password: '123123',
            }),
        ).rejects.toMatchObject({ message: 'Old password does not match' });

        const stored = await fakeUserRepository.findById(user.id);
        expect(save).not.toHaveBeenCalled();
        expect(stored?.name).toBe('Test');
        expect(stored?.password).toBe('123456');
    });

    it('shold not be able to update the profile from non-existing user', async () => {
        await expect(updateProfile.execute({
            userId: 'non-existing-user',
            ip,
            name: 'Test',
            email: 'test@example.com',
        })).rejects.toMatchObject({ message: 'User not found' });
    });

    describe('attempt limits', () => {
        const wrong = { message: 'Old password does not match', statusCode: 400 };
        const blocked = { message: 'Too many attempts', statusCode: 429 };
        let userId: string;

        const changePassword = (oldPassword: string, from = ip) => updateProfile.execute({
            userId,
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            oldPassword,
            password: '123456',
            ip: from,
        });

        const failTimes = async (times: number) => {
            for (let index = 0; index < times; index += 1) {
                await expect(changePassword('wrong')).rejects.toMatchObject(wrong);
            }
        };

        beforeEach(async () => {
            const user = await fakeUserRepository.create({
                name: 'John Doe',
                email: 'johndoe@exemple.com',
                password: '123456',
            });
            userId = user.id;
        });

        it('shold block the user in any IP after 5 wrong old passwords', async () => {
            await failTimes(5);

            const retryAfter = 900;
            await expect(changePassword('123456')).rejects.toMatchObject({ ...blocked, retryAfter });
            await expect(changePassword('123456', '203.0.113.2')).rejects.toMatchObject({ ...blocked, retryAfter });
        });

        it('shold reset the user failures, but not the IP ones, after a right old password', async () => {
            for (let round = 0; round < 7; round += 1) {
                await failTimes(4);
                await changePassword('123456');
            }
            await failTimes(2);

            // 30 falhas somadas no IP, embora o usuário só tenha 2.
            await expect(changePassword('123456')).rejects.toMatchObject(blocked);
            await expect(changePassword('123456', '203.0.113.2')).resolves.toBeDefined();
        });

        it('shold share the IP limit with the login', async () => {
            const authenticateUser = new AuthenticateUserService(
                fakeUserRepository,
                fakeHashProvider,
                fakeAttemptLimiter,
            );
            for (let index = 0; index < 30; index += 1) {
                await expect(authenticateUser.execute({
                    email: `user${index}@exemple.com`,
                    password: 'wrong',
                    ip,
                })).rejects.toMatchObject({ statusCode: 401 });
            }

            await expect(changePassword('123456')).rejects.toMatchObject(blocked);
            await expect(changePassword('123456', '203.0.113.2')).resolves.toBeDefined();
        });

        it('shold compare at most 5 of 20 simultaneous wrong old passwords', async () => {
            const compareHash = jest.spyOn(fakeHashProvider, 'compareHash');

            await Promise.allSettled(Array.from({ length: 20 }, () => changePassword('wrong')));

            expect(compareHash).toHaveBeenCalledTimes(5);
        });

        it('shold not count a failure of the hash comparison', async () => {
            const compareHash = jest.spyOn(fakeHashProvider, 'compareHash')
                .mockRejectedValue(new Error('unavailable'));
            for (let index = 0; index < 40; index += 1) {
                await expect(changePassword('123456')).rejects.toThrow('unavailable');
            }
            compareHash.mockRestore();

            await expect(changePassword('123456')).resolves.toBeDefined();
        });

        it('shold not use the limiter when only the name changes', async () => {
            await failTimes(5);
            const reserve = jest.spyOn(fakeAttemptLimiter, 'reserve');

            const user = await updateProfile.execute({
                userId,
                ip,
                name: 'John Trê',
                email: 'johndoe@exemple.com',
            });

            expect(user.name).toBe('John Trê');
            expect(reserve).not.toHaveBeenCalled();
        });
    });

});
