import { injectable, inject } from 'tsyringe';
import nodemailer,  { Transporter } from 'nodemailer';

import IMailProvider from '../models/IMailProvider';
import ISendMailDTO from '../dtos/ISendMailDTO';
import IMailTemplateProvider from '@shared/container/providers/MailTemplateProvider/models/IMailTemplateProvider';


@injectable()
export default class EtherealMailProvider implements IMailProvider {
    private client?: Promise<Transporter>;

    constructor(
        @inject('MailTemplateProvider')
        private mailTemplateProvider: IMailTemplateProvider,
    ) {}

    // Cria a conta Ethereal no primeiro envio; se falhar, permite nova tentativa.
    private getClient(): Promise<Transporter> {
        if (!this.client) {
            this.client = nodemailer
                .createTestAccount()
                .then(account =>
                    nodemailer.createTransport({
                        host: account.smtp.host,
                        port: account.smtp.port,
                        secure: account.smtp.secure,
                        auth: {
                            user: account.user,
                            pass: account.pass,
                        },
                    }),
                )
                .catch(err => {
                    this.client = undefined;
                    throw err;
                });
        }
        return this.client;
    }

    public async checkDelivery(): Promise<void> {
        console.warn(
            'MAIL_DRIVER is ethereal: NO EMAIL WILL BE DELIVERED. Messages go to a test inbox at ethereal.email. '
            + 'Set MAIL_DRIVER=smtp to deliver them.',
        );
    }

    public async sendMail({to, from, subject, templateData}: ISendMailDTO): Promise<void> {
        const message = await (await this.getClient()).sendMail({
            from: {
                name: from?.name     || 'Equipe GoBarber',
                address: from?.email || 'equipe@gobarber.com.br',
            },
            to: {
                name: to.name,
                address: to.email
            },
            subject,
            html: await this.mailTemplateProvider.parse(templateData),
        });
        console.log('Message sent: %s', message.messageId);
        console.log('Review URL: %s', nodemailer.getTestMessageUrl(message));
    }
}
