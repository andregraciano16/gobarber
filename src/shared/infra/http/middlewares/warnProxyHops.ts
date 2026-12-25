import { Request, Response, NextFunction, RequestHandler } from 'express';

// Avisa uma única vez se o X-Forwarded-For não combina com TRUST_PROXY_HOPS. Só quantidades: os endereços são dados pessoais.
// Um valor maior que o real só aparece enquanto o cliente não manda o cabeçalho por conta própria.
export default function createProxyHopsWarning(hops: number): RequestHandler {
    let warned = false;

    return (request: Request, response: Response, next: NextFunction): void => {
        // O Node junta os cabeçalhos repetidos com vírgula.
        const addresses = String(request.headers['x-forwarded-for'] ?? '').split(',').filter(address => address.trim()).length;

        if (!warned && addresses > 0 && (hops === 0 || addresses < hops)) {
            warned = true;
            console.warn(
                hops === 0
                    ? 'X-Forwarded-For received but TRUST_PROXY_HOPS is 0: the header is being ignored. '
                        + 'If the API is behind a proxy, set TRUST_PROXY_HOPS, or all users will share the same IP limits.'
                    : `X-Forwarded-For received with ${addresses} address(es) but TRUST_PROXY_HOPS is ${hops}: a client can choose its own IP `
                        + 'and escape the limits. Set TRUST_PROXY_HOPS to the real number of proxies.',
            );
        }
        return next();
    };
}
