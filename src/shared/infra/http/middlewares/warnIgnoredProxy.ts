import { Request, Response, NextFunction, RequestHandler } from 'express';

// Avisa uma única vez se a API parece estar atrás de um proxy sem TRUST_PROXY_HOPS definido.
export default function createIgnoredProxyWarning(): RequestHandler {
    let warned = false;

    return (request: Request, response: Response, next: NextFunction): void => {
        if (!warned && request.headers['x-forwarded-for']) {
            warned = true;
            console.warn(
                'X-Forwarded-For received but TRUST_PROXY_HOPS is 0: the header is being ignored. '
                + 'If the API is behind a proxy, set TRUST_PROXY_HOPS, or all users will share the same IP limits.',
            );
        }
        return next();
    };
}
