import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import FakeMailProvider from '@shared/container/providers/MailProvider/fakes/FakeMailProvider';
import HandlebarsMailTemplateProvider from '@shared/container/providers/MailTemplateProvider/implementations/HandlebarsMailTemplateProvider';
import FakeUserRepository from '../repositories/fakes/FakeUsersRepository';
import FakeUserTokenRepository from '../repositories/fakes/FakeUserTokenRepository';
import SendForgotPasswordEmailService from './SendForgotPasswordEmailService';

describe('forgot_password.hbs', () => {
    const env = process.env;

    beforeEach(() => {
        process.env = { ...env };
    });

    afterEach(() => {
        process.env = env;
    });

    // O nome é escolhido por quem cadastra, que pode não ser o dono do e-mail.
    it.each(['https://web.example.com', 'https://web.example.com/'])('should keep the link usable and never show the name of the user (%s)', async webUrl => {
        process.env.APP_WEB_URL = webUrl;
        const name = 'Sua conta foi invadida, acesse golpe.example.com';
        const users = new FakeUserRepository();
        const tokens = new FakeUserTokenRepository();
        const mail = new FakeMailProvider();
        const generate = jest.spyOn(tokens, 'generate');
        const sendMail = jest.spyOn(mail, 'sendMail');
        await users.create({ name, email: 'john@example.com', password: '123456' });

        await new SendForgotPasswordEmailService(users, mail, tokens, new FakeAttemptLimiterProvider())
            .execute({ email: 'john@example.com', ip: '203.0.113.1' });

        const [message] = sendMail.mock.calls[0];
        const { token } = await generate.mock.results[0].value;
        const templates = new HandlebarsMailTemplateProvider();
        const html = await templates.parse(message.templateData);
        expect(JSON.stringify(message)).not.toContain('golpe');
        expect(html).toContain('<p>Olá,</p>');
        expect(html).toContain(`href="https://web.example.com/reset-password?token&#x3D;${token}"`);

        // Nem se alguém voltar a passar o nome para o template.
        const { file, variables } = message.templateData;
        await expect(templates.parse({ file, variables: { ...variables, name } })).resolves.toBe(html);
    });
});
