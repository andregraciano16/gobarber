import FakeUserRepository from '../repositories/fakes/FakeUsersRepository';
import FakeUserTokenRepository from '../repositories/fakes/FakeUserTokenRepository';
import FakeMailProvider from '@shared/container/providers/MailProvider/fakes/FakeMailProvider';

import SendForgotPasswordEmailService from './SendForgotPasswordEmailService';

describe('SendForgotPasswordEmail', () => {

    let fakeUserRepository: FakeUserRepository;
    let fakeMailProvider: FakeMailProvider;
    let fakeUserTokenRepository: FakeUserTokenRepository;
    let sendForgotPasswordEmail: SendForgotPasswordEmailService;

    beforeEach(() => {

        fakeUserRepository = new FakeUserRepository();
        fakeMailProvider = new FakeMailProvider();
        fakeUserTokenRepository = new FakeUserTokenRepository();
        sendForgotPasswordEmail = new SendForgotPasswordEmailService(
            fakeUserRepository,
            fakeMailProvider,
            fakeUserTokenRepository,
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

        await sendForgotPasswordEmail.execute({ email: 'JohnDoe@Exemple.com' });

        expect(sendMail).toHaveBeenCalledWith(
            expect.objectContaining({ to: { name: 'John Doe', email: 'johndoe@exemple.com' } }),
        );
    });

    it('should not send email nor throw for a non existing user', async () => {
        const sendMail = jest.spyOn(fakeMailProvider, 'sendMail');

        await expect(sendForgotPasswordEmail.execute({
            email: 'Johndoe@exemple.com',
        })).resolves.toBeUndefined();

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
        })).resolves.toBeUndefined();
        resolveSend();

        jest.spyOn(fakeMailProvider, 'sendMail').mockRejectedValueOnce(new Error('smtp down'));
        await expect(sendForgotPasswordEmail.execute({
            email: 'Johndoe@exemple.com',
        })).resolves.toBeUndefined();
        await new Promise(resolve => setImmediate(resolve));

        expect(consoleError).toHaveBeenCalled();
        consoleError.mockRestore();
    });
})
