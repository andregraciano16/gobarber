import { injectable, inject } from 'tsyringe';
import path from 'path';

import IUserRepository from '../repositories/IUserRepository';
import IUserTokenRepository from '../repositories/IUserTokenRepository';
import IMailProvider from '@shared/container/providers/MailProvider/models/IMailProvider';

interface IRequest {
    email: string;
}

@injectable()
class SendForgotPasswordEmailService {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository,

        @inject('MailProvider')
        private mailProvider: IMailProvider,

        @inject('UserTokenRepository')
        private userTokenRepository: IUserTokenRepository,
    ) { }

    public async execute({ email }: IRequest): Promise<void> {
        const user = await this.userRepository.findByEmail(email);

        if (!user) {
            // Não revela se o e-mail existe (evita enumeração de usuários)
            return;
        }

        const { token } = await this.userTokenRepository.generate(user.id);

        const forgotPasswordTemplate = path.resolve(
            __dirname,
            '..',
            'views',
            'forgot_password.hbs'
        );

        // Não aguarda o envio: evita diferença de tempo entre e-mail existente
        // e inexistente (enumeração de usuários). Falhas são apenas logadas.
        this.mailProvider
            .sendMail({
            to: {
                name: user.name,
                email: user.email,
            },
            subject: '[GoBarber] Recuperação de senha',
            templateData: {
            file: forgotPasswordTemplate,
            variables: {
                name: user.name,
                link: `${process.env.APP_WEB_URL}/reset-password?token=${token}`,
            },
        },
        })
            .catch(err => {
                console.error('Failed to send forgot password email', err);
            });
    }
}

export default SendForgotPasswordEmailService;
