import { injectable, inject } from 'tsyringe';
import { getHours, isAfter } from 'date-fns';

import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import { formatDay } from '../utils/day';

interface IRequest {
    providerId: string;
    month: number;
    year: number;
    day: number;
}

type IResponse = Array<{
    hour: number;
    available: boolean;
    date: Date;
}>

@injectable()
class ListProviderDayAvailabilityService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,
    ) { }


    public async execute({ providerId, month, year, day }: IRequest): Promise<IResponse> {
        const appointments = await this.appointmentsRepository.findAllInDayFromProvider({
            providerId,
            year,
            month,
            day
        });
        const isClosed = await this.appointmentsRepository.isDayClosed(providerId, formatDay({ year, month, day }));

        const hourStart = 8;

        const eachDays = Array.from(
            { length: 10 },
            (_, index) => index + hourStart,
        );

        const currenceDate = new Date(Date.now());
        const availability = eachDays.map(hour => {
            const appointmentsHour = appointments.find(appointment => {
                return getHours(appointment.date) === hour;
            });
            const compareDate = new Date(year, month -1, day, hour);
            return {
                hour,
                available: !isClosed && !appointmentsHour && isAfter(compareDate, currenceDate),
                // Instante exato desta hora no fuso do negócio: é o que o cliente deve enviar ao agendar.
                date: compareDate,
            };
        });

        return availability;
    }
}

export default ListProviderDayAvailabilityService;
