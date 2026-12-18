import AppError from '@shared/error/AppError';

class EmailAlreadyInUseError extends AppError {
    constructor() {
        super('Email already in use');
    }
}

export default EmailAlreadyInUseError;
