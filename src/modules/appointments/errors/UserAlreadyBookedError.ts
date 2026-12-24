import AppError from '@shared/error/AppError';

class UserAlreadyBookedError extends AppError {
    constructor() {
        super('You already have an appointment at this time');
    }
}

export default UserAlreadyBookedError;
