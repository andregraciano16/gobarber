import AppError from '@shared/error/AppError';
import FakeUserRepository from '../repositories/fakes/FakeUsersRepository';
import FakeHashProvider from '../providers/HashProvider/fakes/FakeHashProvider';

import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import { IAttempt } from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';
import FakeUserTokenRepository from '../repositories/fakes/FakeUserTokenRepository';

import ResetPasswordService from './ResetPasswordService';
import AuthenticateUserService from './AuthenticateUserService';
import { loginByEmail, oldPasswordByUser, passwordByIp } from '../utils/attempts';
import BCryptHashProvider from '../providers/HashProvider/implementation/BCryptHashProvider';
import { createSessionToken, isSessionActive, readSessionToken } from '../utils/sessionToken';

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

        const { token } = (await fakeUserTokenRepository.generate(user.id))!;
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

        const { token } = (await fakeUserTokenRepository.generate(user.id))!;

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

        const first = (await fakeUserTokenRepository.generate(user.id))!;
        const second = (await fakeUserTokenRepository.generate(user.id))!;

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
        const { token } = (await fakeUserTokenRepository.generate('non-existing-user'))!;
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

        const { token } = (await fakeUserTokenRepository.generate(user.id))!;

        jest.spyOn(Date, 'now').mockImplementationOnce(() => {
            const customDate = new Date();
            return customDate.setHours(customDate.getHours() + 3);
        });

        await expect(resetPassword.execute({
            password: '123456',
            token,
        })).rejects.toBeInstanceOf(AppError);

    });

    it.each([
        ['another password', '654321'],
        ['the same password', '123456'],
    ])('should end the open sessions when resetting to %s', async (_, password) => {
        const hashProvider = new BCryptHashProvider();
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: await hashProvider.generateHash('123456'),
        });
        const session = readSessionToken(createSessionToken(user.id, user.password));
        const { token } = (await fakeUserTokenRepository.generate(user.id))!;
        resetPassword = new ResetPasswordService(
            fakeUserRepository,
            fakeUserTokenRepository,
            hashProvider,
            fakeAttemptLimiter,
        );
        expect(session && isSessionActive(session, user.password)).toBe(true);

        await resetPassword.execute({ password, token });

        const updatedUser = await fakeUserRepository.findById(user.id);
        expect(session && updatedUser && isSessionActive(session, updatedUser.password)).toBe(false);
    });

    describe('simultaneous changes', () => {
        const refused = { message: 'User token does not exists', statusCode: 400 };
        let userId: string;

        // Executa a outra mudança depois de este pedido ler o usuário e antes de ele gravar.
        const duringTheHash = (change: () => Promise<unknown>) =>
            jest.spyOn(fakeHashProvider, 'generateHash').mockImplementationOnce(async payload => {
                await change();
                return payload;
            });

        beforeEach(async () => {
            const user = await fakeUserRepository.create({
                name: 'John Doe',
                email: 'johndoe@exemple.com',
                password: '123456',
            });
            userId = user.id;
        });

        it.each([
            ['the same link', false],
            ['another link of the user', true],
        ])('should accept only one of two resets with %s', async (_, otherLink) => {
            const first = (await fakeUserTokenRepository.generate(userId))!;
            const second = otherLink ? (await fakeUserTokenRepository.generate(userId))! : first;
            duringTheHash(() => resetPassword.execute({ password: 'winner', token: second.token }));

            await expect(resetPassword.execute({ password: 'loser', token: first.token }))
                .rejects.toMatchObject(refused);

            expect((await fakeUserRepository.findById(userId))?.password).toBe('winner');
        });

        it('should refuse the reset when the password was changed after the link was checked', async () => {
            const { token } = (await fakeUserTokenRepository.generate(userId))!;
            duringTheHash(() => fakeUserRepository.update(userId, { password: 'from-profile' }));

            await expect(resetPassword.execute({ password: 'loser', token })).rejects.toMatchObject(refused);

            expect((await fakeUserRepository.findById(userId))?.password).toBe('from-profile');
        });

        it('should keep the name, email and avatar changed during the reset', async () => {
            const { token } = (await fakeUserTokenRepository.generate(userId))!;
            const changes = { name: 'John Trê', email: 'johntre@exemple.com', avatar: 'avatar.jpg' };
            duringTheHash(() => fakeUserRepository.update(userId, changes));

            await resetPassword.execute({ password: '654321', token });

            expect(await fakeUserRepository.findById(userId)).toMatchObject({ ...changes, password: '654321' });
        });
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

            const { token } = (await fakeUserTokenRepository.generate(user.id))!;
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

            const { token } = (await fakeUserTokenRepository.generate(user.id))!;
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
