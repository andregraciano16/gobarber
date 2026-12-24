import { IAttempt } from '@shared/container/providers/AttemptLimiterProvider/models/IAttemptLimiterProvider';

export function bookingByUser(userId: string): IAttempt {
    return { rule: 'bookingByUser', key: userId };
}
