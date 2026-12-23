import describeMailError from './describeMailError';

describe('describeMailError', () => {
    it('should keep only the codes of the error', () => {
        const secret = 'john@example.com token=t0ken';
        const err = Object.assign(new Error(secret), {
            code: 'EENVELOPE',
            responseCode: 550,
            response: secret,
            rejected: [secret],
            rejectedErrors: [new Error(secret)],
        });

        expect(describeMailError(err)).toBe('name=Error code=EENVELOPE responseCode=550');
    });

    it('should tell which timeout happened', () => {
        const err = Object.assign(new Error('Timeout'), { code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT' });

        expect(describeMailError(err)).toBe('name=Error code=ETIMEDOUT timeoutType=SOCKET_TIMEOUT');
    });

    describe('without a code', () => {
        const secret = 'john@example.com';

        it.each([
            ['', 'an empty message'],
            [secret, 'a single line'],
            [`Parse error\n    at ${secret} (/fake.js:1:2)\n    at ${secret}`, 'lines that look like a stack'],
        ])('should add only where it happened, never the message %j (%s)', message => {
            const description = describeMailError(new TypeError(message));

            expect(description).toMatch(/^name=TypeError at .*describeMailError\.spec\.ts:\d+:\d+\)?$/);
            expect(description).not.toContain(secret);
        });

        it('should not guess when the message changed after the error was created', () => {
            const stack = `Error: original\n    at ${secret}\n    at fn (/file.js:1:2)`;

            for (const message of ['changed', '', `original: ${secret}`]) {
                expect(describeMailError({ name: 'Error', message, stack })).toBe('name=Error');
            }
        });

        it('should not fail on an error without a stack', () => {
            expect(describeMailError({ name: 'Error', message: secret })).toBe('name=Error');
        });
    });

        it.each([undefined, null, 'john@example.com', 42])('should not show nor fail on %p', value => {
        expect(describeMailError(value)).toBe('');
    });
});
