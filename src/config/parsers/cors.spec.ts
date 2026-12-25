import { parseCorsOrigins } from './cors';
import { parseRateLimitEnabled } from './rateLimit';

const production = { NODE_ENV: 'production' };

describe('parseCorsOrigins', () => {
    it('should accept a comma-separated list of exact origins', () => {
        expect(parseCorsOrigins(undefined, production)).toEqual([]);
        expect(parseCorsOrigins(' ', production)).toEqual([]);
        expect(parseCorsOrigins(' https://a.example.com , http://localhost:3000,http://192.168.0.5:81,', production))
            .toEqual(['https://a.example.com', 'http://localhost:3000', 'http://192.168.0.5:81']);
        expect(parseCorsOrigins('http://web.example.com', {})).toEqual(['http://web.example.com']);
    });

    it.each([
        '*', 'https://*.example.com', 'null', 'a.example.com', 'ftp://a.example.com', 'https://a.example.com/',
        'https://a.example.com/path', 'https://a.example.com?x=1', 'https://A.example.com', 'https://a.example.com:443',
        'https://user@a.example.com', 'https://a.example.com https://b.example.com',
    ])('should refuse %p', value => {
        expect(() => parseCorsOrigins(value, {})).toThrow('CORS_ORIGINS');
    });

    it('should require https in production, except for a local host', () => {
        expect(() => parseCorsOrigins('http://web.example.com', production)).toThrow('https');
    });
});

describe('parseRateLimitEnabled', () => {
    it('should be on by default only in production', () => {
        expect(parseRateLimitEnabled({})).toBe(false);
        expect(parseRateLimitEnabled({ RATE_LIMIT_ENABLED: '' })).toBe(false);
        expect(parseRateLimitEnabled(production)).toBe(true);
        expect(parseRateLimitEnabled({ ...production, RATE_LIMIT_ENABLED: 'false' })).toBe(false);
        expect(parseRateLimitEnabled({ RATE_LIMIT_ENABLED: 'true' })).toBe(true);
    });

    it('should refuse any other value', () => {
        expect(() => parseRateLimitEnabled({ RATE_LIMIT_ENABLED: '1' })).toThrow('RATE_LIMIT_ENABLED');
    });
});
