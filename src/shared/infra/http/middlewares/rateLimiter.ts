import { Request, Response, NextFunction, RequestHandler } from 'express';
import Redis from 'ioredis';
import { RateLimiterRedis, RateLimiterRes } from 'rate-limiter-flexible';

import AppError from '@shared/error/AppError';

// O cliente Redis só é criado quando o middleware é instanciado
// (server.ts só chama quando RATE_LIMIT_ENABLED === 'true').
export default function createRateLimiter(): RequestHandler {
    const redisClient = new Redis({
        host: process.env.REDIS_HOST,
        port: Number(process.env.REDIS_PORT || 6379),
        password: process.env.REDIS_PASS || undefined,
        // Sem fila offline: se o Redis cair, falha rápido em vez de pendurar as requisições.
        enableOfflineQueue: false,
    });

    // Evita "Unhandled error event" derrubando o processo quando o Redis está indisponível.
    redisClient.on('error', err => {
        console.error('Rate limiter Redis error', err.message);
    });

    const limiter = new RateLimiterRedis({
        storeClient: redisClient,
        keyPrefix: 'ratelimit',
        points: 5,
        duration: 5,
    });

    return async (
        request: Request,
        response: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            await limiter.consume(request.ip || 'unknown');
        } catch (err) {
            if (err instanceof RateLimiterRes) {
                return next(new AppError('Too many request', 429));
            }
            // Erro de infraestrutura (Redis indisponível etc.): vai para o handler global (500).
            return next(err);
        }
        return next();
    };
}
