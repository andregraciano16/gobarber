import 'reflect-metadata';
import 'dotenv/config';
import '@config/timezone';

import '@shared/container';
import 'express-async-errors';
import initializeDataSource from '../typeorm';

import express from 'express';
import cors from 'cors';
import { container } from 'tsyringe';

import {errors} from 'celebrate';

import routes from './routes';
import uploadConfig from '../../../config/upload';
import proxyConfig from '../../../config/proxy';
import IMailProvider from '../../container/providers/MailProvider/models/IMailProvider';
import createRateLimiter from './middlewares/rateLimiter';
import createIgnoredProxyWarning from './middlewares/warnIgnoredProxy';
import errorHandler from './middlewares/errorHandler';

const app = express();
app.set('trust proxy', proxyConfig.trustProxyHops);
if (proxyConfig.trustProxyHops === 0) {
    app.use(createIgnoredProxyWarning());
}
app.use(cors());
app.use(express.json());
app.use(
    '/files',
    express.static(uploadConfig.uploadFolder, {
        setHeaders: res => {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Content-Security-Policy', "default-src 'none'");
        },
    }),
);
if (process.env.RATE_LIMIT_ENABLED === 'true') {
    app.use(createRateLimiter());
}
app.use(routes);

app.use(errors());

app.use(errorHandler);

initializeDataSource()
    .then(() => {
        app.listen(3333, () => {
            console.log(' Server started on port 3333!');
            // Em segundo plano: a API já está atendendo.
            container.resolve<IMailProvider>('MailProvider').checkDelivery();
        });
    })
    .catch(err => {
        console.error('Failed to initialize the database connection', err);
        process.exit(1);
    });
