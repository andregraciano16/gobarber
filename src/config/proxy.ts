import { parseTrustProxyHops } from './parsers/proxy';

export default {
    trustProxyHops: parseTrustProxyHops(process.env.TRUST_PROXY_HOPS),
};
