import { Request, Response, NextFunction } from 'express';
import AppError from '@shared/error/AppError';

// Depois do ensureAuthenticated.
export default function ensureProvider(request: Request, response: Response, next: NextFunction): void {
    if (!request.user.isProvider) {
        // Nunca 401: os clientes encerrariam a sessão.
        throw new AppError('Only providers can access this resource', 403);
    }

    next();
}
