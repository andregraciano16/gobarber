import Appointment from '../infra/typeorm/entities/Appointment';
import ICreateAppointmentDTO from '../dtos/ICreateAppointmentDTO';
import IFindAllInMonthFromProviderDTO from '../dtos/IFindAllInMonthFromProviderDTO';
import IFindAllInDayFromProviderDTO from '../dtos/IFindAllInDayFromProviderDTO';

// As consultas ignoram os cancelados, exceto findById e findAllInDayFromProvider com includeCanceled.
export default interface IAppointmentsRepository {

    /**
     * Rejeita com AppointmentAlreadyBookedError se o prestador já tiver agendamento na data e com
     * UserAlreadyBookedError se o cliente já tiver. Se os dois tiverem, pode ser qualquer um dos erros.
     */
    create(data: ICreateAppointmentDTO): Promise<Appointment>;

    /**
     * Só cancela se for do cliente e ainda estiver ativo, numa única operação: entre pedidos simultâneos, um só recebe true.
     */
    cancel(id: string, userId: string, canceledAt: Date): Promise<boolean>;

    findById(id: string): Promise<Appointment | undefined>;

    findByDate(date: Date, provider_id: string): Promise<Appointment | undefined>;

    findByDateFromUser(date: Date, userId: string): Promise<Appointment | undefined>;

    /** Agendamentos do cliente depois do instante, com o prestador, do mais próximo ao mais distante. */
    findAllFromUserAfter(userId: string, date: Date): Promise<Appointment[]>;

    findAllInMonthFromProvider(
        data: IFindAllInMonthFromProviderDTO,
    ): Promise<Appointment[]>;

    /** Em ordem de data; no mesmo horário, o ativo e depois os cancelados, do mais recente ao mais antigo. */
    findAllInDayFromProvider(
        data: IFindAllInDayFromProviderDTO,
    ): Promise<Appointment[]>;

}
