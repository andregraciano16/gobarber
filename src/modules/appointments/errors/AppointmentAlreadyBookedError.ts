import AppError from '@shared/error/AppError';

class AppointmentAlreadyBookedError extends AppError {
    constructor() {
        super('This appointment is already booked');
    }
}

export default AppointmentAlreadyBookedError;
