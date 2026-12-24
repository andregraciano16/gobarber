import Appointment from '../infra/typeorm/entities/Appointment';
import ICreateAppointmentDTO from '../dtos/ICreateAppointmentDTO';
import IFindAllInMonthFromProviderDTO from '../dtos/IFindAllInMonthFromProviderDTO';
import IFindAllInDayFromProviderDTO from '../dtos/IFindAllInDayFromProviderDTO';

// As consultas do prestador ignoram os cancelados pelo cliente, que liberam o horário, mas não os cancelados pelo próprio
// prestador, que continuam ocupando; as do cliente ignoram os dois. Exceções: findById e os parâmetros que os incluem.
export default interface IAppointmentsRepository {

    /**
     * Rejeita com AppointmentAlreadyBookedError se o horário do prestador estiver ocupado e com
     * UserAlreadyBookedError se o cliente já tiver. Se os dois tiverem, pode ser qualquer um dos erros.
     */
    create(data: ICreateAppointmentDTO): Promise<Appointment>;

    /**
     * Só cancela se for do cliente e ainda estiver ativo, numa única operação: entre pedidos simultâneos, um só recebe true.
     */
    cancel(id: string, userId: string, canceledAt: Date): Promise<boolean>;

    /** Como cancel, mas só se for do prestador; o horário continua ocupado. */
    cancelByProvider(id: string, providerId: string, canceledAt: Date): Promise<boolean>;

    findById(id: string): Promise<Appointment | undefined>;

    findByDate(date: Date, provider_id: string): Promise<Appointment | undefined>;

    findByDateFromUser(date: Date, userId: string): Promise<Appointment | undefined>;

    /**
     * Agendamentos do cliente depois do instante, com o prestador, do mais próximo ao mais distante. Com
     * canceledByProviderFrom, também os cancelados pelo prestador a partir daquele instante, depois do ativo no mesmo horário.
     */
    findAllFromUserAfter(userId: string, date: Date, canceledByProviderFrom?: Date): Promise<Appointment[]>;

    findAllInMonthFromProvider(
        data: IFindAllInMonthFromProviderDTO,
    ): Promise<Appointment[]>;

    /** Em ordem de data; no mesmo horário, o ativo e depois os cancelados, do mais recente ao mais antigo. */
    findAllInDayFromProvider(
        data: IFindAllInDayFromProviderDTO,
    ): Promise<Appointment[]>;

}
