// Menor que os 10 s que o Docker espera antes de matar o processo.
const DEADLINE_MS = 8 * 1000;

let close: () => Promise<void> = async () => undefined;
let closing = false;
let signaled = false;
let exitCode = 0;

export function onShutdown(callback: () => Promise<void>): void {
    close = callback;
}

/** Fecha tudo e encerra o processo. Se já estiver encerrando, só registra a falha no código de saída. */
export async function shutdown(code: 0 | 1): Promise<void> {
    exitCode = Math.max(exitCode, code);

    if (closing) {
        return;
    }
    closing = true;

    setTimeout(() => {
        console.error(`Shutdown took longer than ${DEADLINE_MS / 1000} s, exiting with work in progress`);
        process.exit(1);
    }, DEADLINE_MS);

    try {
        await close();
    } catch (err) {
        exitCode = 1;
        // Importa aqui dentro: ele carrega o TypeORM, e este módulo precisa ficar pronto logo no começo.
        const { default: describeError } = await import('@shared/error/describeError');
        console.error('Failed to shut down cleanly:', describeError(err));
    }

    console.log('Shutdown complete');
    process.exit(exitCode);
}

export function handleSignals(): void {
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
        process.on(signal, () => {
            if (signaled) {
                console.error(`${signal} received again, exiting now`);
                process.exit(1);
            }
            signaled = true;
            console.log(`${signal} received, shutting down`);
            shutdown(0);
        });
    }
}
