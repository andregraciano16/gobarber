import { Request, Response, NextFunction, RequestHandler } from 'express';

const HSTS_MAX_AGE = 180 * 24 * 60 * 60;

export default function createSecurityHeaders(production: boolean): RequestHandler {
    return (request: Request, response: Response, next: NextFunction): void => {
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
        response.setHeader('Referrer-Policy', 'no-referrer');
        if (production) {
            response.setHeader('Strict-Transport-Security', `max-age=${HSTS_MAX_AGE}`);
        }
        next();
    };
}
