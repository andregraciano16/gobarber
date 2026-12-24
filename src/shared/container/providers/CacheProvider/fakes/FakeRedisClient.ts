import { EventEmitter } from 'events';
import Redis from 'ioredis';

export type FakeRedisData = Map<string, { value: string; expiresAt: number }>;

const COMMAND_TIMEOUT_MS = 500;
const SCAN_PAGE = 2;

// Cliente falso com o que o RedisCacheProvider usa. Dois clientes com os mesmos dados são duas
// instâncias da API no mesmo Redis. O script em si só roda em um Redis real.
export default class FakeRedisClient extends EventEmitter {

    public status = 'connecting';

    private hung = false;

    private delayed: Array<() => unknown> = [];

    private scanned: string[] = [];

    constructor(public data: FakeRedisData = new Map()) {
        super();
    }

    public asRedis(): Redis {
        return this as unknown as Redis;
    }

    public connect(): void {
        this.status = 'ready';
        this.emit('ready');
    }

    public disconnect(): void {
        this.status = 'reconnecting';
        this.emit('close');
        this.failToReconnect();
    }

    public failToReconnect(): void {
        this.emit('error', new Error('connect ECONNREFUSED'));
    }

    // Conexão de pé, sem resposta: o comando expira no cliente, mas pode ser executado depois.
    public hang(): void {
        this.hung = true;
    }

    public resume(): void {
        this.hung = false;
        this.runDelayed();
    }

    public runDelayed(): void {
        this.delayed.splice(0).forEach(command => command());
    }

    public get(key: string): Promise<string | null> {
        return this.run(() => this.read(key));
    }

    public set(key: string, value: unknown, _: 'EX', seconds: number): Promise<'OK'> {
        return this.run(() => this.write(key, value, seconds));
    }

    public del(...keys: string[]): Promise<number> {
        return this.run(() => keys.filter(key => this.data.delete(key)).length);
    }

    public scan(cursor: string, _: 'MATCH', pattern: string): Promise<[string, string[]]> {
        return this.run(() => {
            // Página pela posição da chave no início da varredura: apagar no meio não pula nenhuma.
            const start = Number(cursor);
            if (start === 0) {
                this.scanned = [...this.data.keys()];
            }
            const page = this.scanned.slice(start, start + SCAN_PAGE);
            const next = start + SCAN_PAGE;

            return [
                next < this.scanned.length ? String(next) : '0',
                page.filter(key => key.startsWith(pattern.replace('*', ''))),
            ];
        });
    }

    public eval(_: string, keyCount: number, ...args: Array<string | number>): Promise<number> {
        const [key, ...marks] = args.slice(0, keyCount) as string[];
        const [value, seconds] = args.slice(keyCount);

        return this.run(() => {
            if (marks.some(mark => this.read(mark) !== null)) {
                return 0;
            }
            if (this.read(key) === null) {
                this.write(key, value, Number(seconds));
            }
            return 1;
        });
    }

    private read(key: string): string | null {
        const item = this.data.get(key);
        return item && item.expiresAt > Date.now() ? item.value : null;
    }

    private write(key: string, value: unknown, seconds: number): 'OK' {
        this.data.set(key, { value: String(value), expiresAt: Date.now() + seconds * 1000 });
        return 'OK';
    }

    private async run<T>(command: () => T): Promise<T> {
        if (this.status !== 'ready') {
            throw new Error('Stream is not writeable');
        }
        if (this.hung) {
            this.delayed.push(command);
            return new Promise((_, reject) => {
                setTimeout(() => reject(new Error('Command timed out')), COMMAND_TIMEOUT_MS);
            });
        }
        return command();
    }
}
