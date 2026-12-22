import { hash, compare } from 'bcryptjs';
import IHashProvider from '../models/IHashProvider';

// O bcryptjs calcula na thread principal. Muitos hashes ao mesmo tempo param o event loop e fazem
// vencer os tempos limite de outras operações, como os do Redis no limite de tentativas.
const MAX_CONCURRENT = 4;

class BCryptHashProvider implements IHashProvider {

    private running = 0;

    private waiting: (() => void)[] = [];

    public async generateHash(payload: string): Promise<string> {
        return this.enqueue(() => hash(payload, 8));
    }

    public async compareHash(payload: string, hashed: string): Promise<boolean> {
        return this.enqueue(() => compare(payload, hashed));
    }

    // Fila única para hash e comparação (o provider é singleton no container).
    private async enqueue<T>(task: () => Promise<T>): Promise<T> {
        if (this.running >= MAX_CONCURRENT) {
            // Quem termina passa a própria vaga para o próximo, sem alterar "running".
            await new Promise<void>(resolve => { this.waiting.push(resolve); });
        } else {
            this.running += 1;
        }

        try {
            return await task();
        } finally {
            const next = this.waiting.shift();

            if (next) {
                next();
            } else {
                this.running -= 1;
            }
        }
    }
}

export default BCryptHashProvider;
