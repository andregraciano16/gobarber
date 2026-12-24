import { injectable, inject } from 'tsyringe';
import { getDaysInMonth, getDate, isAfter } from 'date-fns';

import ProviderNotFoundError from '../errors/ProviderNotFoundError';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import { formatDay } from '../utils/day';

interface IRequest {
    providerId: string;
    month: number;
    year: number;
}

type IResponse = Array<{
    day: number;
    available: boolean;
}>

@injectable()
class ListProviderMonthAvailabilityService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,

        @inject('UserRepository')
        private userRepository: IUserRepository,
    ) { }


    public async execute({ providerId, month, year }: IRequest): Promise<IResponse> {
        const provider = await this.userRepository.findById(providerId);

        if (!provider?.isProvider) {
            throw new ProviderNotFoundError(404);
        }

        const appointments = await this.appointmentsRepository.findAllInMonthFromProvider({
            providerId,
            year,
            month,
        });
        const closedDays = await this.appointmentsRepository.findClosedDaysInMonth({ providerId, year, month });

        const numberOfDaysInMonth = getDaysInMonth(new Date(year, month - 1));
        const eachDays = Array.from(
            { length: numberOfDaysInMonth },
            (_, index) => index + 1,
        );
        const availability = eachDays.map(day => {
            
            const compareDate = new Date(year, month - 1, day, 23, 59, 59);
            
            const appointmentsDay = appointments.filter(appointment => {
                return getDate(appointment.date) === day;
            });
            return {
                day,
                available:
                    isAfter(compareDate, new Date()) &&
                    appointmentsDay.length < 10 &&
                    !closedDays.includes(formatDay({ year, month, day })),
            };
        });

        return availability;
    }
}

export default ListProviderMonthAvailabilityService;
