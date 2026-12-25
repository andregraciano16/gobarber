const running = new Set<Promise<unknown>>();

// Para o que ninguém espera (ex.: e-mail enviado depois da resposta): o encerramento da API aguarda. Trate os erros antes.
export function runInBackground(task: Promise<unknown>): void {
    const tracked = task.finally(() => running.delete(tracked));
    running.add(tracked);
}

export async function waitForBackgroundTasks(): Promise<void> {
    while (running.size > 0) {
        await Promise.allSettled(running);
    }
}
