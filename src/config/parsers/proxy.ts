// Mais que isso é engano: cada um a mais deixa o cliente escolher o próprio IP.
const MAX_HOPS = 5;

// Quantos proxies confiáveis existem na frente da API. Nunca vira `true`: isso aceitaria
// qualquer X-Forwarded-For e deixaria o cliente escolher o próprio IP.
export function parseTrustProxyHops(value: string | undefined): number {
    if (!value) {
        return 0;
    }

    if (!/^\d$/.test(value) || Number(value) > MAX_HOPS) {
        throw new Error(`TRUST_PROXY_HOPS must be an integer from 0 to ${MAX_HOPS} (number of trusted proxies)`);
    }

    return Number(value);
}
