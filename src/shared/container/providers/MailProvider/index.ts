import { container, instanceCachingFactory } from 'tsyringe';

import mailConfig from '@config/mail';
import IMailTemplateProvider from '@shared/container/providers/MailTemplateProvider/models/IMailTemplateProvider';
import IMailProvider from './models/IMailProvider';

import EtherealMailProvider from './implementations/EtherealMailProvider';
import SmtpMailProvider from './implementations/SmtpMailProvider';

container.register<IMailProvider>('MailProvider', {
    useFactory: instanceCachingFactory<IMailProvider>(dependencies =>
        mailConfig.driver === 'smtp'
            ? new SmtpMailProvider(mailConfig, dependencies.resolve<IMailTemplateProvider>('MailTemplateProvider'))
            : dependencies.resolve(EtherealMailProvider),
    ),
});
