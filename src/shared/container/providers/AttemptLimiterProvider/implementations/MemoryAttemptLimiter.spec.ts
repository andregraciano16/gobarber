import { IAttempt } from '../models/IAttemptLimiterProvider';
import FakeAttemptLimiterProvider from '../fakes/FakeAttemptLimiterProvider';

// Expiração da contagem em memória (mesma usada quando o Redis está fora).
const byUser: IAttempt = { rule: 'oldPasswordByUser', key: 'user' };
const forgot: IAttempt = { rule: 'forgotByEmail', key: 'email' };

const MINUTES = 60 * 1000;

let provider: FakeAttemptLimiterProvider;

const failTimes = async (times: number) => {
    for (let index = 0; index < times; index += 1) {
        await provider.reserve([byUser]);
        await provider.fail([byUser]);
    }
};

describe('MemoryAttemptLimiter expiration', () => {

    beforeEach(() => {
        jest.useFakeTimers();
        provider = new FakeAttemptLimiterProvider();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('should count the window from the first failure, without sliding', async () => {
        await failTimes(2);
        jest.advanceTimersByTime(10 * MINUTES);
        await failTimes(2);
        jest.advanceTimersByTime(5 * MINUTES);

        await failTimes(4);
        await expect(provider.reserve([byUser])).resolves.toBeUndefined();
    });

    it('should block from the last failure and not extend it on refused attempts', async () => {
        await failTimes(4);
        jest.advanceTimersByTime(14 * MINUTES);
        await failTimes(1);

        jest.advanceTimersByTime(14 * MINUTES);
        await expect(provider.reserve([byUser])).rejects.toMatchObject({ retryAfter: 60 });
        await provider.release([byUser]);

        jest.advanceTimersByTime(1 * MINUTES);
        await expect(provider.reserve([byUser])).resolves.toBeUndefined();
    });

    it('should let requests through again after the window of a rule without block', async () => {
        for (let index = 0; index < 3; index += 1) {
            await provider.hit(forgot);
        }
        jest.advanceTimersByTime(30 * MINUTES);
        await expect(provider.hit(forgot)).rejects.toMatchObject({ retryAfter: 1800 });

        jest.advanceTimersByTime(30 * MINUTES);
        await expect(provider.hit(forgot)).resolves.toBeUndefined();
    });
});
