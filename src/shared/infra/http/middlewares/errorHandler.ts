import { STATUS_CODES } from 'http';
import { Request, Response, NextFunction } from 'express';
import { MulterError } from 'multer';

import AppError from '@shared/error/AppError';
import describeError from '@shared/error/describeError';

// Handler global: fica depois das rotas e do errors() do celebrate.
export default function errorHandler(
    err: Error & { status?: number; type?: string },
    request: Request,
    response: Response,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express só reconhece error handler com 4 parâmetros
    next: NextFunction,
): Response {
    if (err instanceof AppError) {
        if (err.retryAfter !== undefined) {
            response.setHeader('Retry-After', err.retryAfter);
        }
        return response.status(err.statusCode).json({
            status: 'error',
            message: err.message,
            // Ausente do JSON quando indefinido.
            retryAfter: err.retryAfter,
        });
    }
    if (err instanceof MulterError) {
        const statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        return response.status(statusCode).json({
            status: 'error',
            message: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 2MB)' : 'Invalid upload',
        });
    }
    // Requisição recusada pelo Express ou pelo leitor do corpo. Não registre o erro nem devolva a mensagem:
    // eles podem trazer o corpo recebido, com senha.
    if (err.status && err.status >= 400 && err.status < 500) {
        return response.status(err.status).json({
            status: 'error',
            message: err.type === 'entity.parse.failed' ? 'Invalid JSON' : STATUS_CODES[err.status],
        });
    }
    // O mesmo id da linha do pedido no log e do cabeçalho X-Request-Id.
    const { requestId } = response.locals;
    console.error(...(requestId ? [`id=${requestId}`] : []), describeError(err));
    return response.status(500).json({
        status: 'error',
        message: 'Internal server error',
    });
}
