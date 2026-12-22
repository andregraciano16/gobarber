import FakeUserRepository from '../repositories/fakes/FakeUsersRepository';
import FakeHashProvider from '../providers/HashProvider/fakes/FakeHashProvider';
import AuthenticateUserService from './AuthenticateUserService';
import AppError from '@shared/error/AppError';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import { getRounds } from 'bcryptjs';
import BCryptHashProvider from '../providers/HashProvider/implementation/BCryptHashProvider';
import { isSessionActive, readSessionToken } from '../utils/sessionToken';
import unknownUserHash from '../utils/unknownUserHash';

const ip = '203.0.113.1';

let fakeUserRepository: FakeUserRepository;
let fakeHashProvider: FakeHashProvider;
let fakeAttemptLimiter: FakeAttemptLimiterProvider;
let authenticateUser: AuthenticateUserService;

describe('AuthenticateUser', () => {

    beforeEach(() => {
        fakeUserRepository = new FakeUserRepository();
        fakeHashProvider = new FakeHashProvider();
        fakeAttemptLimiter = new FakeAttemptLimiterProvider();

        authenticateUser = new AuthenticateUserService(
            fakeUserRepository,
            fakeHashProvider,
            fakeAttemptLimiter,
        );
    });

    it('should be able to authenticate', async () => {

        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        const response = await authenticateUser.execute({
            email: 'Johndoe@exemple.com',
            password: '123456',
            ip,
        });

        expect(response).toHaveProperty('token');
        expect(response.user).toEqual(user);

    });

    it('should authenticate regardless of the email case', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const response = await authenticateUser.execute({
            email: 'JohnDoe@Exemple.com',
            password: '123456',
            ip,
        });

        expect(response.user.id).toBe(user.id);
    });

    it('should be able to authenticate with non existing user', async () => {

        await expect(authenticateUser.execute({
            email: 'Johndoe@exemple.com',
            password: '123456',
            ip,
        })).rejects.toBeInstanceOf(AppError);

    });

    it('should be able to authenticate with wrong password', async () => {

        await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        await expect(authenticateUser.execute({
            email: 'Johndoe@exemple.com',
            password: '1234567',
            ip,
        })).rejects.toBeInstanceOf(AppError);

    });

    describe('session', () => {
        const createUser = () => fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        const login = async () => {
            const { token } = await authenticateUser.execute({ email: 'johndoe@exemple.com', password: '123456', ip });
            const session = readSessionToken(token);
            if (!session) {
                throw new Error('invalid token');
            }
            return session;
        };

        it('should create a session tied to the current password', async () => {
            const user = await createUser();

            const session = await login();

            expect(session.userId).toBe(user.id);
            expect(isSessionActive(session, '123456')).toBe(true);
            expect(isSessionActive(session, '654321')).toBe(false);
        });

        it('should create a session already ended when the password changes during the login', async () => {
            const user = await createUser();
            jest.spyOn(fakeHashProvider, 'compareHash').mockImplementationOnce(async () => {
                await fakeUserRepository.update(user.id, { password: '654321' });
                return true;
            });

            const session = await login();

            expect(isSessionActive(session, '654321')).toBe(false);
        });
    });

    describe('attempt limits', () => {
        const email = 'johndoe@exemple.com';
        const wrong = { message: 'Incorrect email/password combination', statusCode: 401 };
        const blocked = { message: 'Too many attempts', statusCode: 429 };

        const login = (password: string, from = ip, account = email) =>
            authenticateUser.execute({ email: account, password, ip: from });

        const failTimes = async (times: number, from: (index: number) => string = () => ip, account = email) => {
            for (let index = 0; index < times; index += 1) {
                await expect(login('wrong', from(index), account)).rejects.toMatchObject(wrong);
            }
        };

        const advance = (minutes: number) => jest.setSystemTime(Date.now() + minutes * 60 * 1000);

        beforeEach(async () => {
            jest.useFakeTimers({ now: new Date('2020-05-10T12:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
            await fakeUserRepository.create({ name: 'John Doe', email, password: '123456' });
        });

        afterEach(() => {
            jest.useRealTimers();
        });

        it('should block the email and IP for 15 minutes after 5 failures, even with the right password', async () => {
            await failTimes(4);
            advance(14);
            await failTimes(1);

            const compareHash = jest.spyOn(fakeHashProvider, 'compareHash');
            await expect(login('123456')).rejects.toMatchObject({ ...blocked, retryAfter: 900 });
            expect(compareHash).not.toHaveBeenCalled();

            // Outro IP continua entrando na mesma conta.
            await expect(login('123456', '203.0.113.2')).resolves.toHaveProperty('token');

            // Tentar durante o bloqueio não o prolonga.
            advance(14);
            await expect(login('123456')).rejects.toMatchObject({ ...blocked, retryAfter: 60 });
            advance(1);
            await expect(login('123456')).resolves.toHaveProperty('token');
        });

        it('should reset the email and IP failures after a right password', async () => {
            await failTimes(4);
            await login('123456');
            await failTimes(4);
            await expect(login('123456')).resolves.toHaveProperty('token');
        });

        it('should count the same account regardless of the email case', async () => {
            await failTimes(3);
            await failTimes(2, () => ip, 'JohnDoe@Exemple.com');
            await expect(login('123456')).rejects.toMatchObject(blocked);
        });

        it('should count the same client for IPv4-mapped addresses and for the same IPv6 /64', async () => {
            await failTimes(5, index => (index % 2 ? ip : `::ffff:${ip}`));
            await expect(login('123456')).rejects.toMatchObject(blocked);

            await failTimes(5, index => `2001:db8:1:2::${index + 1}`);
            await expect(login('123456', '2001:db8:1:2:ffff::9')).rejects.toMatchObject(blocked);
            await expect(login('123456', '2001:db8:1:3::1')).resolves.toHaveProperty('token');
        });

        it('should block the account for any IP after 50 failures, without resetting on success', async () => {
            await failTimes(49, index => `198.51.100.${index}`);
            await login('123456');
            await failTimes(1, () => '198.51.100.49');

            await expect(login('123456')).rejects.toMatchObject({ ...blocked, retryAfter: 900 });
            advance(15);
            await expect(login('123456')).resolves.toHaveProperty('token');
        });

        it('should block the IP after 30 failures in any account, without resetting on success', async () => {
            for (let index = 0; index < 29; index += 1) {
                await failTimes(1, () => ip, `user${index}@exemple.com`);
            }
            await login('123456');
            await failTimes(1);

            await expect(login('123456')).rejects.toMatchObject({ ...blocked, retryAfter: 900 });
            await expect(login('123456', '203.0.113.2')).resolves.toHaveProperty('token');
        });

        it('should not count in the account the attempts of a blocked IP', async () => {
            for (let index = 0; index < 30; index += 1) {
                await failTimes(1, () => ip, `user${index}@exemple.com`);
            }
            for (let index = 0; index < 60; index += 1) {
                await expect(login('wrong')).rejects.toMatchObject(blocked);
            }

            await failTimes(49, index => `198.51.100.${index}`);
            await expect(login('123456', '203.0.113.2')).resolves.toHaveProperty('token');
        });

        it('should compare at most 5 of 20 simultaneous wrong passwords', async () => {
            const compareHash = jest.spyOn(fakeHashProvider, 'compareHash');

            const results = await Promise.allSettled(Array.from({ length: 20 }, () => login('wrong')));

            const statuses = results.map(result => (result as PromiseRejectedResult).reason.statusCode);
            expect(compareHash).toHaveBeenCalledTimes(5);
            expect(statuses.filter(status => status === 401)).toHaveLength(5);
            expect(statuses.filter(status => status === 429)).toHaveLength(15);
            await expect(login('123456')).rejects.toMatchObject({ ...blocked, retryAfter: 900 });
        });

        it('should not leave the account blocked after simultaneous right passwords', async () => {
            const results = await Promise.allSettled(Array.from({ length: 60 }, () => login('123456')));

            // Enquanto as primeiras não terminam, as demais são convidadas a tentar em 1 segundo.
            const refused = results.filter(result => result.status === 'rejected') as PromiseRejectedResult[];
            refused.forEach(({ reason }) => expect(reason).toMatchObject({ ...blocked, retryAfter: 1 }));
            expect(refused.length).toBeLessThan(60);

            await failTimes(4);
            await expect(login('123456')).resolves.toHaveProperty('token');
        });

        it.each([
            ['the database', () => jest.spyOn(fakeUserRepository, 'findByEmail')],
            ['the hash comparison', () => jest.spyOn(fakeHashProvider, 'compareHash')],
        ])('should not count a failure of %s', async (_, spy) => {
            const failing = spy().mockRejectedValue(new Error('unavailable'));
            for (let index = 0; index < 60; index += 1) {
                await expect(login('123456')).rejects.toThrow('unavailable');
            }
            failing.mockRestore();

            await failTimes(4);
            await expect(login('123456')).resolves.toHaveProperty('token');
        });

        it('should answer the same and compare a hash when the email does not exist', async () => {
            const compareHash = jest.spyOn(fakeHashProvider, 'compareHash');

            await failTimes(5, () => ip, 'unknown@exemple.com');

            expect(compareHash).toHaveBeenCalledTimes(5);
            expect(compareHash).toHaveBeenCalledWith('wrong', unknownUserHash);
            await expect(login('wrong', ip, 'unknown@exemple.com')).rejects.toMatchObject({ ...blocked, retryAfter: 900 });
        });

        it('should not authenticate an unknown email even if the password matches the fake hash', async () => {
            await expect(login(unknownUserHash, ip, 'unknown@exemple.com')).rejects.toMatchObject(wrong);
        });

        it('should use for unknown emails a valid hash with the cost of the real ones', async () => {
            const hashProvider = new BCryptHashProvider();

            expect(getRounds(unknownUserHash)).toBe(getRounds(await hashProvider.generateHash('123456')));
            expect(await hashProvider.compareHash('123456', unknownUserHash)).toBe(false);
        });
    });

})
