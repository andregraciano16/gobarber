import { Request, Response, NextFunction, RequestHandler } from 'express';
import { container } from 'tsyringe';

import normalizeIp from '@modules/users/utils/normalizeIp';
import IAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';

// Limite global por IP. Acima dele o provider lança o mesmo 429 dos outros limites.
export default function createRateLimiter(): RequestHandler {
    const limiter = container.resolve<IAttemptLimiterProvider>('AttemptLimiterProvider');

    return async (
        request: Request,
        response: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            await limiter.hit({ rule: 'requestByIp', key: normalizeIp(request.ip) });
        } catch (err) {
            return next(err);
        }
        return next();
    };
}
