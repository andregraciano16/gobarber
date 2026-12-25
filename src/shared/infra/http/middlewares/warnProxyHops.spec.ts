import { Request, Response } from 'express';
import createProxyHopsWarning from './warnProxyHops';

describe('warnProxyHops', () => {
    let warn: jest.SpyInstance;

    beforeEach(() => {
        warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
        warn.mockRestore();
    });

    const createReceiver = (hops: number) => {
        const next = jest.fn();
        const middleware = createProxyHopsWarning(hops);
        return {
            next,
            receive: (forwarded?: string) =>
                middleware({ headers: { 'x-forwarded-for': forwarded } } as unknown as Request, {} as Response, next),
        };
    };

    it('should warn only once, without logging the IP, and always continue, when the header is ignored', () => {
        const { next, receive } = createReceiver(0);

        receive();
        expect(warn).not.toHaveBeenCalled();

        receive('203.0.113.1');
        receive('203.0.113.2');

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0].join(' ')).not.toContain('203.0.113');
        expect(next).toHaveBeenCalledTimes(3);
    });

    it('should warn only once, with the counts only, when there are fewer addresses than proxies', () => {
        const { next, receive } = createReceiver(3);

        // Sem o cabeçalho é a verificação de saúde do próprio servidor, que não passa pelo proxy.
        for (const forwarded of [undefined, '', '203.0.113.1, 203.0.113.2, 203.0.113.3', '1, 2, 3, 4']) {
            receive(forwarded);
        }
        expect(warn).not.toHaveBeenCalled();

        receive('203.0.113.1, 203.0.113.2');
        receive('203.0.113.1');

        expect(warn).toHaveBeenCalledTimes(1);
        const [message] = warn.mock.calls[0];
        expect(message).toContain('2 address(es) but TRUST_PROXY_HOPS is 3');
        expect(message).not.toContain('203.0.113');
        expect(next).toHaveBeenCalledTimes(6);
    });
});
