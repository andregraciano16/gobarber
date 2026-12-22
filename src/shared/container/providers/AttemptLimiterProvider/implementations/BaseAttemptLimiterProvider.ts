import { RateLimiterAbstract, RateLimiterRes } from 'rate-limiter-flexible';

import attemptLimits, { AttemptRule, IAttemptLimit } from '@config/attemptLimits';
import TooManyAttemptsError from '@shared/error/TooManyAttemptsError';
import IAttemptLimiterProvider, { IAttempt } from '../models/IAttemptLimiterProvider';
import { FAIL, HIT, RELEASE, RESERVE } from './operations';

export type Limiters = Record<AttemptRule, RateLimiterAbstract>;

export function createLimiters(
    create: (rule: AttemptRule, limit: IAttemptLimit) => RateLimiterAbstract,
): Limiters {
    return Object.fromEntries(
        Object.entries(attemptLimits).map(([rule, limit]) => [
            rule,
            create(rule as AttemptRule, limit),
        ]),
    ) as Limiters;
}

export default abstract class BaseAttemptLimiterProvider implements IAttemptLimiterProvider {

    protected abstract limiters: Limiters;

    public async reserve(attempts: IAttempt[]): Promise<void> {
        await this.ready();

        const reserved: IAttempt[] = [];

        // Em sequência: quem é barrado não toca nas regras seguintes e desfaz as anteriores.
        for (const attempt of attempts) {
            try {
                await this.consume(attempt, RESERVE);
            } catch (err) {
                await this.release(reserved);
                throw err;
            }
            reserved.push(attempt);
        }
    }

    public async fail(attempts: IAttempt[]): Promise<void> {
        await Promise.all(attempts.map(({ rule, key }) =>
            this.limiters[rule].penalty(key, FAIL, {
                customDuration: attemptLimits[rule].blockDuration,
            }),
        ));
    }

    public async release(attempts: IAttempt[]): Promise<void> {
        await Promise.all(attempts.map(({ rule, key }) =>
            this.limiters[rule].reward(key, RELEASE),
        ));
    }

    public async clear(attempts: IAttempt[]): Promise<void> {
        await this.ready();
        await Promise.all(attempts.map(({ rule, key }) => this.limiters[rule].delete(key)));
    }

    public async hit(attempt: IAttempt): Promise<void> {
        await this.ready();
        await this.consume(attempt, HIT);
    }

    protected async ready(): Promise<void> {
        // Sem conexão para esperar.
    }

    private async consume({ rule, key }: IAttempt, operation: number): Promise<void> {
        try {
            await this.limiters[rule].consume(key, operation);
        } catch (err) {
            if (err instanceof RateLimiterRes) {
                throw new TooManyAttemptsError(Math.max(Math.ceil(err.msBeforeNext / 1000), 1));
            }
            throw err;
        }
    }
}
