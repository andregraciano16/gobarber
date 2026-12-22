import AppError from './AppError';

class TooManyAttemptsError extends AppError {
    constructor(retryAfter: number) {
        super('Too many attempts', 429, retryAfter);
    }
}

export default TooManyAttemptsError;
