describe('shutdown', () => {
    let exit: jest.SpyInstance;
    let error: jest.SpyInstance;
    let listeners: Record<string, () => void>;
    let subject: typeof import('./shutdown');

    // O módulo guarda o estado do encerramento: cada teste usa um novo.
    beforeEach(async () => {
        jest.resetModules();
        jest.useFakeTimers();
        listeners = {};
        exit = jest.spyOn(process, 'exit').mockImplementation(() => undefined as never);
        error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        jest.spyOn(process, 'on').mockImplementation(((event: string, listener: () => void) => {
            listeners[event] = listener;
            return process;
        }) as typeof process.on);
        subject = await import('./shutdown');
        subject.handleSignals();
    });

    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    it.each(['SIGTERM', 'SIGINT'])('should close everything and exit with 0 on %s', async signal => {
        let finish: () => void = () => undefined;
        subject.onShutdown(() => new Promise(resolve => { finish = resolve; }));

        listeners[signal]();
        await jest.advanceTimersByTimeAsync(7000);
        expect(exit).not.toHaveBeenCalled();

        finish();
        await jest.advanceTimersByTimeAsync(0);
        expect(exit.mock.calls).toEqual([[0]]);
    });

    it('should exit with 0 on a signal received before the API is ready', async () => {
        listeners.SIGTERM();
        await jest.advanceTimersByTimeAsync(0);

        expect(exit.mock.calls).toEqual([[0]]);
    });

    it('should exit with 1 when the deadline passes', async () => {
        subject.onShutdown(() => new Promise(() => undefined));

        listeners.SIGTERM();
        await jest.advanceTimersByTimeAsync(7999);
        expect(exit).not.toHaveBeenCalled();

        await jest.advanceTimersByTimeAsync(1);
        expect(exit.mock.calls).toEqual([[1]]);
    });

    it('should exit at once on the second signal', () => {
        subject.onShutdown(() => new Promise(() => undefined));

        listeners.SIGINT();
        expect(exit).not.toHaveBeenCalled();
        listeners.SIGTERM();
        expect(exit.mock.calls).toEqual([[1]]);
    });

    it('should close only once and exit with 1 when something fails, even while already shutting down', async () => {
        let finish: () => void = () => undefined;
        const close = jest.fn(() => new Promise<void>(resolve => { finish = resolve; }));
        subject.onShutdown(close);

        listeners.SIGTERM();
        subject.shutdown(1);
        finish();
        await jest.advanceTimersByTimeAsync(0);

        expect(close).toHaveBeenCalledTimes(1);
        expect(exit.mock.calls).toEqual([[1]]);
    });

    it('should exit with 1 when closing fails', async () => {
        subject.onShutdown(async () => { throw new Error('pool failed'); });

        await subject.shutdown(0);

        expect(exit.mock.calls).toEqual([[1]]);
        expect(error).toHaveBeenCalledWith('Failed to shut down cleanly:', expect.stringContaining('pool failed'));
    });
});
