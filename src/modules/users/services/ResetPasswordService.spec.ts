import AppError from '@shared/error/AppError';
import FakeUserRepository from '../repositories/fakes/FakeUsersRepository';
import FakeHashProvider from '../providers/HashProvider/fakes/FakeHashProvider';

import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import { IAttempt } from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';
import FakeUserTokenRepository from '../repositories/fakes/FakeUserTokenRepository';

import ResetPasswordService from './ResetPasswordService';
import AuthenticateUserService from './AuthenticateUserService';
import { loginByEmail, oldPasswordByUser, passwordByIp } from '../utils/attempts';

describe('ResetPasswordService', () => {

    let fakeUserRepository: FakeUserRepository;
    let fakeHashProvider: FakeHashProvider;
    let fakeUserTokenRepository: FakeUserTokenRepository;
    let fakeAttemptLimiter: FakeAttemptLimiterProvider;
    let resetPassword: ResetPasswordService;

    beforeEach(() => {

        fakeUserRepository = new FakeUserRepository();
        fakeHashProvider = new FakeHashProvider();
        fakeUserTokenRepository = new FakeUserTokenRepository();
        fakeAttemptLimiter = new FakeAttemptLimiterProvider();
        resetPassword = new ResetPasswordService(
            fakeUserRepository,
            fakeUserTokenRepository,
            fakeHashProvider,
            fakeAttemptLimiter,
        );

    });

    it('should be able to reset password', async () => {

        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        const { token } = await fakeUserTokenRepository.generate(user.id);
        const generatedHash = jest.spyOn(fakeHashProvider, 'generateHash');

        await resetPassword.execute({
            password: '123456',
            token,
        });

        const updatedUser = await fakeUserRepository.findById(user.id);

        expect(generatedHash).toHaveBeenCalledWith('123456');
        expect(updatedUser?.password).toBe('123456');

    });

    it('should not be able to reuse the same token', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        const { token } = await fakeUserTokenRepository.generate(user.id);

        await resetPassword.execute({ password: '654321', token });

        await expect(
            resetPassword.execute({ password: '111111', token }),
        ).rejects.toBeInstanceOf(AppError);
    });

    it('should invalidate all tokens of the user after resetting', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        const first = await fakeUserTokenRepository.generate(user.id);
        const second = await fakeUserTokenRepository.generate(user.id);

        await resetPassword.execute({ password: '654321', token: first.token });

        expect(await fakeUserTokenRepository.findByToken(second.token)).toBeUndefined();
    });

    it('should be able to reset password with non-existing token', async () => {
        await expect(
            resetPassword.execute({
                password: '123456',
                token: 'non-existing-token',
            }),
        ).rejects.toBeInstanceOf(AppError);
    });

    it('should be able to reset password with non-existing user', async () => {
        const { token } = await fakeUserTokenRepository.generate('non-existing-user');
        await expect(
            resetPassword.execute({
                token,
                password: '123456',
            }),
        ).rejects.toBeInstanceOf(AppError);
    });

    it('should be able to reset password if passed more than 2 hours', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        const { token } = await fakeUserTokenRepository.generate(user.id);

        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            const customDate = new Date();
            return customDate.setHours(customDate.getHours() + 3);
        });

        await expect(resetPassword.execute({
            password: '123456',
            token,
        })).rejects.toBeInstanceOf(AppError);

    });

    describe('attempt limits', () => {
        const email = 'johndoe@exemple.com';
        const blocked = { message: 'Too many attempts', statusCode: 429 };

        const blockAll = async (attempts: IAttempt[]) => {
            for (const attempt of attempts) {
                await Promise.all(Array.from({ length: 50 }, () => fakeAttemptLimiter.fail([attempt])));
                await expect(fakeAttemptLimiter.reserve([attempt])).rejects.toMatchObject(blocked);
            }
        };

        it('should release the login in every IP blocked for the account', async () => {
            const authenticateUser = new AuthenticateUserService(
                fakeUserRepository,
                fakeHashProvider,
                fakeAttemptLimiter,
            );
            const user = await fakeUserRepository.create({ name: 'John Doe', email, password: '123456' });
            const ips = ['203.0.113.1', '203.0.113.2'];
            for (const ip of ips) {
                for (let index = 0; index < 5; index += 1) {
                    await expect(authenticateUser.execute({ email, password: 'wrong', ip }))
                        .rejects.toMatchObject({ statusCode: 401 });
                }
                await expect(authenticateUser.execute({ email, password: '123456', ip }))
                    .rejects.toMatchObject(blocked);
            }

            const { token } = await fakeUserTokenRepository.generate(user.id);
            await resetPassword.execute({ password: '654321', token });

            for (const ip of ips) {
                await expect(authenticateUser.execute({ email, password: '654321', ip }))
                    .resolves.toHaveProperty('token');
            }
        });

        it('should release the account limits, but not the IP one', async () => {
            const user = await fakeUserRepository.create({ name: 'John Doe', email, password: '123456' });
            const released = [loginByEmail(email), oldPasswordByUser(user.id)];
            const kept = passwordByIp('203.0.113.1');
            await blockAll([...released, kept]);

            const { token } = await fakeUserTokenRepository.generate(user.id);
            await resetPassword.execute({ password: '654321', token });

            await expect(fakeAttemptLimiter.reserve(released)).resolves.toBeUndefined();
            await expect(fakeAttemptLimiter.reserve([kept])).rejects.toMatchObject(blocked);
        });

        it('should not release the account when the reset is refused', async () => {
            const clear = jest.spyOn(fakeAttemptLimiter, 'clear');

            await expect(
                resetPassword.execute({ password: '654321', token: 'non-existing-token' }),
            ).rejects.toBeInstanceOf(AppError);

            expect(clear).not.toHaveBeenCalled();
        });
    });
})
