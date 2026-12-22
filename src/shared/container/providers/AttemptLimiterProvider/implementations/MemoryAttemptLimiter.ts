import { IRateLimiterOptions, RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';

import { HIT, PENDING_RETRY_MS, RESERVE } from './operations';

interface IRecord {
    pending: number;
    failed: number;
    expiresAt: number;
}

const SWEEP_INTERVAL_MS = 60 * 1000;

// Mesmas regras do script Lua do RedisAttemptLimiterProvider, na memória do processo.
// O contador original da biblioteca não separa reserva de falha e fica negativo ao devolver
// uma reserva cuja chave já expirou. Cada método é síncrono por dentro, logo atômico.
export default class MemoryAttemptLimiter extends RateLimiterMemory {

    private records = new Map<string, IRecord>();

    private nextSweep = 0;

    // onCount avisa a cada contagem feita aqui (usado para registrar que o Redis falhou).
    constructor(options: IRateLimiterOptions, private onCount: () => void = () => undefined) {
        super(options);
    }

    public async consume(key: string, operation = RESERVE): Promise<RateLimiterRes> {
        this.onCount();
        this.sweep();

        const record = this.find(key);
        const blocked = record.failed >= this.points;

        if (blocked || record.pending + record.failed >= this.points) {
            throw new RateLimiterRes(
                0,
                blocked ? record.expiresAt - Date.now() : PENDING_RETRY_MS,
                this.points + 1,
            );
        }

        if (operation === HIT) {
            record.failed += 1;
        } else {
            record.pending += 1;
        }

        return this.store(key, record);
    }

    // Falha. customDuration é a duração do bloqueio.
    public async penalty(
        key: string,
        _operation?: number,
        options: { customDuration?: number } = {},
    ): Promise<RateLimiterRes> {
        this.onCount();

        const record = this.find(key);

        record.pending = Math.max(record.pending - 1, 0);
        record.failed += 1;

        if (record.failed === this.points && options.customDuration) {
            record.expiresAt = Date.now() + options.customDuration * 1000;
        }

        return this.store(key, record);
    }

    // Devolução.
    public async reward(key: string): Promise<RateLimiterRes> {
        this.onCount();

        const record = this.find(key);

        record.pending = Math.max(record.pending - 1, 0);

        return this.store(key, record);
    }

    public async delete(key: string): Promise<boolean> {
        return this.records.delete(key);
    }

    private find(key: string): IRecord {
        const record = this.records.get(key);

        if (record && record.expiresAt > Date.now()) {
            return record;
        }

        return { pending: 0, failed: 0, expiresAt: Date.now() + this.msDuration };
    }

    private store(key: string, record: IRecord): RateLimiterRes {
        const total = record.pending + record.failed;

        if (total === 0) {
            this.records.delete(key);
        } else {
            this.records.set(key, record);
        }

        return new RateLimiterRes(
            Math.max(this.points - total, 0),
            record.expiresAt - Date.now(),
            total,
        );
    }

    private sweep(): void {
        const now = Date.now();

        if (now < this.nextSweep) {
            return;
        }

        this.nextSweep = now + SWEEP_INTERVAL_MS;
        this.records.forEach((record, key) => {
            if (record.expiresAt <= now) {
                this.records.delete(key);
            }
        });
    }
}
