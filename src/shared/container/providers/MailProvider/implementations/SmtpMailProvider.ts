import nodemailer, { Transporter } from 'nodemailer';
import SMTPTransport from 'nodemailer/lib/smtp-transport';

import { ISmtpMailConfig } from '@config/parsers/mail';
import IMailTemplateProvider from '@shared/container/providers/MailTemplateProvider/models/IMailTemplateProvider';
import IMailProvider from '../models/IMailProvider';
import ISendMailDTO from '../dtos/ISendMailDTO';
import describeMailError from '../utils/describeMailError';

const SECOND = 1000;

export default class SmtpMailProvider implements IMailProvider {
    private client: Transporter;

    constructor(
        private config: ISmtpMailConfig,
        private mailTemplateProvider: IMailTemplateProvider,
    ) {
        // O forceAuth falta nos tipos do nodemailer.
        const options: SMTPTransport.Options & { forceAuth: boolean } = {
            host: config.host,
            port: config.port,
            auth: {
                user: config.user,
                pass: config.pass,
            },
            // Sem isto, um servidor que não anuncia AUTH receberia a mensagem sem login.
            forceAuth: true,
            // 465 já abre em TLS. Nas demais a conexão só segue depois do STARTTLS: sem ele, o envio
            // falha antes do login.
            secure: config.port === 465,
            requireTLS: true,
            // Explícito para que NODE_TLS_REJECT_UNAUTHORIZED=0 e NODE_OPTIONS não enfraqueçam a conexão.
            tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
            // Do DNS até o fim do STARTTLS (padrão: 2 min).
            connectionTimeout: 15 * SECOND,
            // Tempo sem resposta do servidor (padrão: 10 min).
            socketTimeout: 60 * SECOND,
        };
        this.client = nodemailer.createTransport(options);
    }

    public async checkDelivery(): Promise<void> {
        if (this.config.insecureLink) {
            console.warn('APP_WEB_URL uses http: the password reset link should use https.');
        }

        try {
            await this.client.verify();
            console.log('SMTP connection and login verified on %s', this.config.host);
        } catch (err) {
            console.error('SMTP connection or login check failed, emails may not be sent:', describeMailError(err));
        }
    }

    public async sendMail({ to, from, subject, templateData }: ISendMailDTO): Promise<void> {
        const message = await this.client.sendMail({
            from: {
                name: from?.name || this.config.from.name,
                address: from?.email || this.config.from.email,
            },
            to: {
                name: to.name,
                address: to.email,
            },
            subject,
            html: await this.mailTemplateProvider.parse(templateData),
        });
        console.log('Message sent: %s', message.messageId);
    }
}
