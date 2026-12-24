import Appointment from '../infra/typeorm/entities/Appointment';
import ICreateAppointmentDTO from '../dtos/ICreateAppointmentDTO';
import IFindAllInMonthFromProviderDTO from '../dtos/IFindAllInMonthFromProviderDTO';
import IFindAllInDayFromProviderDTO from '../dtos/IFindAllInDayFromProviderDTO';

// As consultas do prestador ignoram os cancelados pelo cliente, que liberam o horário, mas não os cancelados pelo próprio
// prestador, que continuam ocupando até serem liberados; as do cliente ignoram os dois. Exceções: findById e os parâmetros
// que os incluem.
// Os dias fechados ficam aqui porque são gravados junto com os agendamentos. São sempre texto, "yyyy-MM-dd" no fuso do negócio.
export default interface IAppointmentsRepository {

    /**
     * Rejeita com ProviderNotFoundError se o prestador não for barbeiro, com AppointmentAlreadyBookedError se o horário dele
     * estiver ocupado ou o dia fechado e com UserAlreadyBookedError se o cliente já tiver. Se os dois tiverem, pode ser
     * qualquer um dos dois últimos.
     */
    create(data: ICreateAppointmentDTO): Promise<Appointment>;

    /**
     * O usuário deixa de ser barbeiro, a não ser que tenha agendamentos ativos depois do instante: devolve quantos são, e
     * com algum nada muda. Depois disso, create recusa agendar com ele.
     */
    removeProvider(providerId: string, now: Date): Promise<number>;

    /**
     * Só cancela se for do cliente e ainda estiver ativo, numa única operação: entre pedidos simultâneos, um só recebe true.
     */
    cancel(id: string, userId: string, canceledAt: Date): Promise<boolean>;

    /** Como cancel, mas só se for do prestador; o horário continua ocupado. */
    cancelByProvider(id: string, providerId: string, canceledAt: Date): Promise<boolean>;

    /** Libera o horário, só se for do prestador e tiver sido cancelado por ele. */
    release(id: string, providerId: string): Promise<void>;

    /**
     * Fecha o dia e cancela, como o prestador, os ativos depois do instante: ou tudo, ou nada. Devolve os cancelados agora,
     * em ordem de data. O horário deles fica livre: quem bloqueia é o dia. Depois disso, create recusa o dia até ele reabrir.
     */
    closeDay(providerId: string, day: string, now: Date): Promise<Pick<Appointment, 'userId' | 'date'>[]>;

    reopenDay(providerId: string, day: string): Promise<void>;

    isDayClosed(providerId: string, day: string): Promise<boolean>;

    /** Em ordem. */
    findClosedDaysInMonth(data: IFindAllInMonthFromProviderDTO): Promise<string[]>;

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
