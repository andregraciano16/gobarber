import '@shared/container';
import 'express-async-errors';

import express, { Express, Request, Response } from 'express';
import cors from 'cors';

import {errors} from 'celebrate';

import { parseCorsOrigins } from '@config/parsers/cors';
import { parseRateLimitEnabled } from '@config/parsers/rateLimit';
import uploadConfig from '@config/upload';
import proxyConfig from '@config/proxy';
import routes from './routes';
import createRateLimiter from './middlewares/rateLimiter';
import createProxyHopsWarning from './middlewares/warnProxyHops';
import createSecurityHeaders from './middlewares/securityHeaders';
import createRequestLog from './middlewares/requestLog';
import errorHandler from './middlewares/errorHandler';

const PREFLIGHT_CACHE_SECONDS = 10 * 60;

// Em produção, só o web e as origens extras leem as respostas. Pedido sem Origin (app, monitor) passa igual.
function corsOrigin(): string | string[] {
    if (process.env.NODE_ENV !== 'production') {
        return '*';
    }
    return [new URL(process.env.APP_WEB_URL as string).origin, ...parseCorsOrigins(process.env.CORS_ORIGINS, process.env)];
}

// Só monta a aplicação; quem abre a porta e as conexões é o start.ts.
export default function createApp(): Express {
    const production = process.env.NODE_ENV === 'production';
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', proxyConfig.trustProxyHops);
    app.use(createProxyHopsWarning(proxyConfig.trustProxyHops));
    // Antes de tudo: valem também para erros, 404 e 429.
    app.use(createSecurityHeaders(production));
    app.use(createRequestLog(production));
    // Responde o preflight aqui mesmo, sem gastar o limite.
    app.use(cors({ origin: corsOrigin(), exposedHeaders: ['Retry-After'], maxAge: PREFLIGHT_CACHE_SECONDS }));
    // /files e /health ficam antes do limite e fora do log.
    app.use(
        '/files',
        (request, response, next) => {
            response.locals.skipRequestLog = true;
            next();
        },
        express.static(uploadConfig.uploadFolder, { redirect: false }),
        (request: Request, response: Response) => {
            response.sendStatus(404);
        },
    );
    app.get('/health', (request, response) => {
        response.locals.skipRequestLog = true;
        response.setHeader('Cache-Control', 'no-store');
        response.json({ status: 'ok' });
    });
    if (parseRateLimitEnabled(process.env)) {
        app.use(createRateLimiter());
    }
    app.use(express.json());
    app.use(routes);
    // Sem isto, o 404 padrão do Express trocaria o Content-Security-Policy.
    app.use((request, response) => {
        response.sendStatus(404);
    });

    app.use(errors());

    app.use(errorHandler);

    return app;
}
