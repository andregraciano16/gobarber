import Appointment from '../infra/typeorm/entities/Appointment';
import ICreateAppointmentDTO from '../dtos/ICreateAppointmentDTO';
import IFindAllInMonthFromProviderDTO from '../dtos/IFindAllInMonthFromProviderDTO';
import IFindAllInDayFromProviderDTO from '../dtos/IFindAllInDayFromProviderDTO';

export default interface IAppointmentsRepository {

    /**
     * Rejeita com AppointmentAlreadyBookedError se o prestador já tiver agendamento na data e com
     * UserAlreadyBookedError se o cliente já tiver. Se os dois tiverem, pode ser qualquer um dos erros.
     */
    create(data: ICreateAppointmentDTO): Promise<Appointment>;

    findByDate(date: Date, provider_id: string): Promise<Appointment | undefined>;

    findByDateFromUser(date: Date, userId: string): Promise<Appointment | undefined>;

    findAllInMonthFromProvider(
        data: IFindAllInMonthFromProviderDTO,
    ): Promise<Appointment[]>;

    findAllInDayFromProvider(
        data: IFindAllInDayFromProviderDTO,
    ): Promise<Appointment[]>;

}
