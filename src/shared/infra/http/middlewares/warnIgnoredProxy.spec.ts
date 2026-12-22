import { Request, Response } from 'express';
import createIgnoredProxyWarning from './warnIgnoredProxy';

describe('warnIgnoredProxy', () => {
    it('should warn only once, without logging the IP, and always continue', () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const next = jest.fn();
        const middleware = createIgnoredProxyWarning();
        const receive = (headers: Request['headers']) => middleware({ headers } as Request, {} as Response, next);

        receive({});
        expect(warn).not.toHaveBeenCalled();

        receive({ 'x-forwarded-for': '203.0.113.1' });
        receive({ 'x-forwarded-for': '203.0.113.2' });

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0].join(' ')).not.toContain('203.0.113');
        expect(next).toHaveBeenCalledTimes(3);
        warn.mockRestore();
    });
});
