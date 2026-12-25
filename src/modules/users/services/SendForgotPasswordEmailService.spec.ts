import FakeUserRepository from '../repositories/fakes/FakeUsersRepository';
import FakeUserTokenRepository from '../repositories/fakes/FakeUserTokenRepository';
import FakeMailProvider from '@shared/container/providers/MailProvider/fakes/FakeMailProvider';

import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import { waitForBackgroundTasks } from '@shared/utils/backgroundTasks';
import SendForgotPasswordEmailService from './SendForgotPasswordEmailService';

const ip = '203.0.113.1';

describe('SendForgotPasswordEmail', () => {

    let fakeUserRepository: FakeUserRepository;
    let fakeMailProvider: FakeMailProvider;
    let fakeUserTokenRepository: FakeUserTokenRepository;
    let fakeAttemptLimiter: FakeAttemptLimiterProvider;
    let sendForgotPasswordEmail: SendForgotPasswordEmailService;

    beforeEach(() => {

        fakeUserRepository = new FakeUserRepository();
        fakeMailProvider = new FakeMailProvider();
        fakeUserTokenRepository = new FakeUserTokenRepository();
        fakeAttemptLimiter = new FakeAttemptLimiterProvider();
        sendForgotPasswordEmail = new SendForgotPasswordEmailService(
            fakeUserRepository,
            fakeMailProvider,
            fakeUserTokenRepository,
            fakeAttemptLimiter,
        );

    });

    it('should be able to recover the password using the email', async () => {

        const sendMail = jest.spyOn(fakeMailProvider, 'sendMail');
        await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });
        await sendForgotPasswordEmail.execute({
            email: 'Johndoe@exemple.com',
            ip,
        });
        expect(sendMail).toHaveBeenCalled();

    });

    it('should recover the password regardless of the email case', async () => {
        const sendMail = jest.spyOn(fakeMailProvider, 'sendMail');
        await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        await sendForgotPasswordEmail.execute({ email: 'JohnDoe@Exemple.com', ip });

        expect(sendMail).toHaveBeenCalledWith(
            expect.objectContaining({ to: { email: 'johndoe@exemple.com' } }),
        );
    });

    it('should not send email nor throw for a non existing user', async () => {
        const sendMail = jest.spyOn(fakeMailProvider, 'sendMail');

        await expect(sendForgotPasswordEmail.execute({
            email: 'Johndoe@exemple.com',
            ip,
        })).resolves.toBeUndefined();

        expect(sendMail).not.toHaveBeenCalled();
    });

    it('should not send email nor throw when the account is deleted after the search', async () => {
        const sendMail = jest.spyOn(fakeMailProvider, 'sendMail');
        jest.spyOn(fakeUserTokenRepository, 'generate').mockResolvedValueOnce(undefined);
        const { email } = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });

        await expect(sendForgotPasswordEmail.execute({ email, ip })).resolves.toBeUndefined();

        expect(sendMail).not.toHaveBeenCalled();
    });

    it('should generate a forgot password token', async () => {

        const generateToken = jest.spyOn(fakeUserTokenRepository, 'generate');
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });
        await sendForgotPasswordEmail.execute({
            email: 'Johndoe@exemple.com',
            ip,
        });
        expect(generateToken).toHaveBeenCalledWith(user.id);
    });

    it('should not wait for nor fail because of the email delivery', async () => {
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        let resolveSend: () => void = () => undefined;
        jest.spyOn(fakeMailProvider, 'sendMail').mockImplementationOnce(
            () => new Promise<void>(resolve => { resolveSend = resolve; }),
        );
        await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        await expect(sendForgotPasswordEmail.execute({
            email: 'Johndoe@exemple.com',
            ip,
        })).resolves.toBeUndefined();

        // Quem encerra a API espera o envio.
        const delivered = jest.fn();
        const waiting = waitForBackgroundTasks().then(delivered);
        await new Promise(resolve => setImmediate(resolve));
        expect(delivered).not.toHaveBeenCalled();
        resolveSend();
        await waiting;

        jest.spyOn(fakeMailProvider, 'sendMail').mockRejectedValueOnce(new Error('smtp down'));
        await expect(sendForgotPasswordEmail.execute({
            email: 'Johndoe@exemple.com',
            ip,
        })).resolves.toBeUndefined();
        await new Promise(resolve => setImmediate(resolve));

        expect(consoleError).toHaveBeenCalled();
        consoleError.mockRestore();
    });

    it('should log a delivery failure without the email, the link nor the server response', async () => {
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const response = '550 <johndoe@exemple.com> refused: http://localhost/reset-password?token=t0ken';
        jest.spyOn(fakeMailProvider, 'sendMail').mockRejectedValueOnce(Object.assign(new Error(response), {
            code: 'EENVELOPE',
            responseCode: 550,
            command: 'RCPT TO',
            response,
            rejected: ['johndoe@exemple.com'],
        }));
        await fakeUserRepository.create({ name: 'John Doe', email: 'johndoe@exemple.com', password: '123456' });

        await sendForgotPasswordEmail.execute({ email: 'johndoe@exemple.com', ip });
        await new Promise(resolve => setImmediate(resolve));

        expect(consoleError.mock.calls).toEqual([[
            'Failed to send forgot password email:',
            'name=Error code=EENVELOPE responseCode=550 command=RCPT TO',
        ]]);
        consoleError.mockRestore();
    });

    describe('attempt limits', () => {
        const email = 'johndoe@exemple.com';
        const forgot = (account: string, from: string) => sendForgotPasswordEmail.execute({ email: account, ip: from });

        beforeEach(async () => {
            jest.useFakeTimers({ now: new Date('2020-05-10T12:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
            await fakeUserRepository.create({ name: 'John Doe', email, password: '123456' });
        });

        afterEach(() => {
            jest.useRealTimers();
        });

        it('should silently stop sending after 3 requests for the same email in 1 hour', async () => {
            const sendMail = jest.spyOn(fakeMailProvider, 'sendMail');
            const generate = jest.spyOn(fakeUserTokenRepository, 'generate');

            await Promise.all([1, 2, 3, 4, 5].map(index =>
                forgot(index % 2 ? email : 'JohnDoe@Exemple.com', `203.0.113.${index}`),
            ));
            expect(sendMail).toHaveBeenCalledTimes(3);
            expect(generate).toHaveBeenCalledTimes(3);

            // Pedidos acima do limite não prolongam a espera.
            jest.setSystemTime(Date.now() + 59 * 60 * 1000);
            await forgot(email, ip);
            expect(sendMail).toHaveBeenCalledTimes(3);
            jest.setSystemTime(Date.now() + 60 * 1000);
            await forgot(email, ip);
            expect(sendMail).toHaveBeenCalledTimes(4);
        });

        it('should answer the same after 3 requests when the email does not exist', async () => {
            for (let index = 0; index < 5; index += 1) {
                await expect(forgot('unknown@exemple.com', ip)).resolves.toBeUndefined();
            }
        });

        it('should refuse the IP after 10 requests until the end of the window', async () => {
            const sendMail = jest.spyOn(fakeMailProvider, 'sendMail');
            for (let index = 0; index < 10; index += 1) {
                await forgot(`user${index}@exemple.com`, ip);
            }

            jest.setSystemTime(Date.now() + 20 * 60 * 1000);
            const refused = { message: 'Too many attempts', statusCode: 429, retryAfter: 40 * 60 };
            for (let index = 0; index < 4; index += 1) {
                await expect(forgot(email, ip)).rejects.toMatchObject(refused);
            }

            // Os pedidos barrados pelo IP não contaram para o e-mail.
            await forgot(email, '203.0.113.2');
            expect(sendMail).toHaveBeenCalledTimes(1);

            jest.setSystemTime(Date.now() + 40 * 60 * 1000);
            await expect(forgot(email, ip)).resolves.toBeUndefined();
        });
    });
})
