// Quantos proxies confiáveis existem na frente da API. Nunca vira `true`: isso aceitaria
// qualquer X-Forwarded-For e deixaria o cliente escolher o próprio IP.
export function parseTrustProxyHops(value: string | undefined): number {
    if (!value) {
        return 0;
    }

    if (!/^\d{1,2}$/.test(value)) {
        throw new Error(
            `TRUST_PROXY_HOPS must be an integer from 0 to 99 (number of trusted proxies), received "${value}"`,
        );
    }

    return Number(value);
}

export default {
    trustProxyHops: parseTrustProxyHops(process.env.TRUST_PROXY_HOPS),
};
