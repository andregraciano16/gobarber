import { parseTrustProxyHops } from './proxy';

describe('parseTrustProxyHops', () => {
    it.each([
        [undefined, 0],
        ['', 0],
        ['0', 0],
        ['2', 2],
    ])('should read %p as %p', (value, hops) => {
        expect(parseTrustProxyHops(value)).toBe(hops);
    });

    it.each(['true', 'false', '-1', '1.5', '1e1', 'loopback', ' 1', '1000'])('should refuse %p', value => {
        expect(() => parseTrustProxyHops(value)).toThrow('TRUST_PROXY_HOPS');
    });
});
