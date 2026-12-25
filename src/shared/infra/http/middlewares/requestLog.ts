import { randomUUID } from 'crypto';
import { performance } from 'perf_hooks';
import { Request, Response, NextFunction, RequestHandler } from 'express';

import { findRouteTemplate } from '../routes';

// Dá um id a cada pedido e, com o log ligado, escreve uma linha quando ele termina. A linha não leva nada do que
// o cliente enviou: nem IP, nem URL (pode ter token), só o modelo da rota.
export default function createRequestLog(enabled: boolean): RequestHandler {
    return (request: Request, response: Response, next: NextFunction): void => {
        const id = randomUUID();
        response.locals.requestId = id;
        response.setHeader('X-Request-Id', id);

        // O navegador manda um preflight (OPTIONS) antes de quase todo pedido do web: só repetiria a linha.
        if (enabled && request.method !== 'OPTIONS') {
            const start = performance.now();
            // O close vem também quando o cliente desiste antes da resposta.
            response.once('close', () => {
                if (response.locals.skipRequestLog) {
                    return;
                }
                const route = findRouteTemplate(request.method, request.originalUrl) || 'desconhecida';
                const status = response.writableFinished ? response.statusCode : 'abandonado';
                const duration = Math.round(performance.now() - start);
                console.log(`request id=${id} method=${request.method} route=${route} status=${status} duration=${duration}ms`);
            });
        }

        next();
    };
}
