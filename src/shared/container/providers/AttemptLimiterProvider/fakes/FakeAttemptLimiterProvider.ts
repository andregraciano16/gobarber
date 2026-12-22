import BaseAttemptLimiterProvider, { createLimiters } from '../implementations/BaseAttemptLimiterProvider';
import MemoryAttemptLimiter from '../implementations/MemoryAttemptLimiter';

export default class FakeAttemptLimiterProvider extends BaseAttemptLimiterProvider {

    protected limiters = createLimiters((_, { points, duration }) =>
        new MemoryAttemptLimiter({ points, duration }),
    );

}
