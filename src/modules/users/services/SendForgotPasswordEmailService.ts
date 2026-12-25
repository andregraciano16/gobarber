import { injectable, inject } from 'tsyringe';
import path from 'path';

import IUserRepository from '../repositories/IUserRepository';
import IUserTokenRepository from '../repositories/IUserTokenRepository';
import IMailProvider from '@shared/container/providers/MailProvider/models/IMailProvider';
import describeMailError from '@shared/container/providers/MailProvider/utils/describeMailError';
import IAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';
import TooManyAttemptsError from '@shared/error/TooManyAttemptsError';
import { runInBackground } from '@shared/utils/backgroundTasks';
import { forgotByEmail, forgotByIp } from '../utils/attempts';

interface IRequest {
    email: string;
    ip: string | undefined;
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

        @inject('AttemptLimiterProvider')
        private attemptLimiter: IAttemptLimiterProvider,
    ) { }

    public async execute({ email, ip }: IRequest): Promise<void> {
        await this.attemptLimiter.hit(forgotByIp(ip));

        try {
            await this.attemptLimiter.hit(forgotByEmail(email));
        } catch (err) {
            if (err instanceof TooManyAttemptsError) {
                // Responde como sucesso: não envia mais e-mails nem revela que o limite foi atingido
                return;
            }
            throw err;
        }

        const user = await this.userRepository.findByEmail(email);

        if (!user) {
            // Não revela se o e-mail existe (evita enumeração de usuários)
            return;
        }

        const userToken = await this.userTokenRepository.generate(user.id);

        if (!userToken) {
            // A conta foi excluída depois da busca.
            return;
        }

        const { token } = userToken;

        const forgotPasswordTemplate = path.resolve(
            __dirname,
            '..',
            'views',
            'forgot_password.hbs'
        );

        // Não aguarda o envio: evita diferença de tempo entre e-mail existente
        // e inexistente (enumeração de usuários). Falhas são apenas logadas.
        runInBackground(this.mailProvider
            .sendMail({
            // Sem o nome do cadastro, no destinatário e no texto: qualquer um pode criar uma conta com o
            // e-mail de outra pessoa e escrever no nome um golpe, que sairia no nosso e-mail.
            to: {
                email: user.email,
            },
            subject: '[GoBarber] Recuperação de senha',
            templateData: {
            file: forgotPasswordTemplate,
            variables: {
                link: `${process.env.APP_WEB_URL?.replace(/\/+$/, '')}/reset-password?token=${token}`,
            },
        },
        })
            .catch(err => {
                console.error('Failed to send forgot password email:', describeMailError(err));
            }));
    }
}

export default SendForgotPasswordEmailService;
