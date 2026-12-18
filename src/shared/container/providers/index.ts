import { container } from 'tsyringe';

import IStorageProvider from './StorageProvider/models/IStorageProvider';
import DiskStorageProvider from './StorageProvider/implementations/DiskStorageProvider';

import IImageProvider from './ImageProvider/models/IImageProvider';
import SharpImageProvider from './ImageProvider/implementations/SharpImageProvider';

import IMailProvider from './MailProvider/models/IMailProvider';
import EtherealMailProvider from './MailProvider/implementations/EtherealMailProvider';

import IMailTemplateProvider from './MailTemplateProvider/models/IMailTemplateProvider';
import HandlebarsMailTemplateProvider from './MailTemplateProvider/implementations/HandlebarsMailTemplateProvider';

import './CacheProvider';

container.registerSingleton<IStorageProvider> (
    'StorageProvider',
    DiskStorageProvider,
);

container.registerSingleton<IImageProvider> (
    'ImageProvider',
    SharpImageProvider,
);

container.registerInstance<IMailTemplateProvider> (
    'MailTemplateProvider',
    new HandlebarsMailTemplateProvider(),
);

container.registerInstance<IMailProvider> (
    'MailProvider',
    container.resolve(EtherealMailProvider),
);

