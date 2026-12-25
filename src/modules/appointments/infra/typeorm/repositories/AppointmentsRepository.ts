import { format } from 'date-fns';
import { And, EntityManager, Equal, Repository, Raw, IsNull, MoreThan, MoreThanOrEqual, QueryFailedError } from 'typeorm';
import AppDataSource from '@shared/infra/typeorm/data-source';
import { lockActiveUsers, lockInOrder } from '@shared/infra/typeorm/locks';
import IAppointmentRepository from '@modules/appointments/repositories/IAppointmentsRepository';
import AppointmentAlreadyBookedError from '@modules/appointments/errors/AppointmentAlreadyBookedError';
import ProviderNotFoundError from '@modules/appointments/errors/ProviderNotFoundError';
import UserAlreadyBookedError from '@modules/appointments/errors/UserAlreadyBookedError';
import InvalidSessionError from '@modules/users/errors/InvalidSessionError';
import User from '@modules/users/infra/typeorm/entities/User';
import UserToken from '@modules/users/infra/typeorm/entities/UserToken';
import Notification from '@modules/notifications/infra/typeorm/entities/Notification';
import Appointment, { UNIQUE_PROVIDER_DATE, UNIQUE_USER_DATE } from '../entities/Appointment';
import ClosedDay from '../entities/ClosedDay';
import ICreateAppointmentDTO from '@modules/appointments/dtos/ICreateAppointmentDTO';
import IFindAllInMonthFromProviderDTO from '../../../dtos/IFindAllInMonthFromProviderDTO';
import IFindAllInDayFromProviderDTO from '../../../dtos/IFindAllInDayFromProviderDTO';
import IDeletedUserDTO from '../../../dtos/IDeletedUserDTO';
import INextAppointmentsDTO from '../../../dtos/INextAppointmentsDTO';
import { formatDay } from '../../../utils/day';

const PG_UNIQUE_VIOLATION = '23505';

// Ocupam o horário do prestador, como no índice único: os ativos e os cancelados por ele, até serem liberados.
// O find une os filtros com OR.
const OCCUPYING = [{ canceledAt: IsNull() }, { canceledByProvider: true, slotReleased: false }];

const activeAfter = (date: Date) => ({ date: MoreThan(date), canceledAt: IsNull() });

const byDate = (a: Pick<Appointment, 'date'>, b: Pick<Appointment, 'date'>) => a.date.getTime() - b.date.getTime();

function isUniqueViolation(err: unknown, constraintName: string): boolean {
    if (!(err instanceof QueryFailedError)) {
        return false;
    }
    const { code, constraint } = err.driverError as { code?: string; constraint?: string };
    return code === PG_UNIQUE_VIOLATION && constraint === constraintName;
}

// Agendar e fechar o mesmo dia do prestador, um de cada vez, até o fim da transação: a chave única não protege um
// agendamento de um fechamento simultâneo. O lock vem antes de qualquer linha, para não haver deadlock com quem o espera.
async function lockDay(manager: EntityManager, providerId: string, day: string): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`closed-day:${providerId}:${day}`]);
}

class AppointmentsRepository implements IAppointmentRepository {
    private ormRepository: Repository<Appointment>;

    constructor() {
        this.ormRepository = AppDataSource.getRepository(Appointment);
    }

    public async findById(id: string): Promise<Appointment | undefined> {
        const findAppointment = await this.ormRepository.findOne({ where: { id } });
        return findAppointment ?? undefined;
    }

    public async findByDate(date: Date, providerId: string): Promise<Appointment | undefined> {
        
        const findAppointment = await this.ormRepository.findOne({
            where: OCCUPYING.map(status => ({ date, providerId, ...status })),
        });
        return findAppointment ?? undefined;
    }

    public async findByDateFromUser(date: Date, userId: string): Promise<Appointment | undefined> {
        const findAppointment = await this.ormRepository.findOne({
            where: { date, userId, canceledAt: IsNull() },
        });
        return findAppointment ?? undefined;
    }

    public async findAllFromUserAfter(userId: string, date: Date, canceledByProviderFrom?: Date): Promise<Appointment[]> {
        return this.ormRepository.find({
            where: [
                { userId, date: MoreThan(date), canceledAt: IsNull() },
                ...(canceledByProviderFrom
                    ? [{ userId, date: MoreThanOrEqual(canceledByProviderFrom), canceledByProvider: true }]
                    : []),
            ],
            relations: ['provider'],
            order: {
                date: 'ASC',
                canceledAt: { direction: 'DESC', nulls: 'FIRST' },
            },
        });
    }

    public async findAllInMonthFromProvider({ providerId, month, year }: IFindAllInMonthFromProviderDTO): Promise<Appointment[]>{
        const parsedMonth = String(month).padStart(2, '0');
        const appointment = this.ormRepository.find({
            where: OCCUPYING.map(status => ({
                providerId,
                date: Raw(
                    (dateFieldName: string) => `to_char(${dateFieldName}, 'MM-YYYY') = :monthYear`,
                    { monthYear: `${parsedMonth}-${year}` },
                ),
                ...status,
            })),
        });
        return appointment;
    }

    public async findAllInDayFromProvider({ providerId, month, year, day, includeCanceled }: IFindAllInDayFromProviderDTO): Promise<Appointment[]>{
        
        const parsedMonth = String(month).padStart(2, '0');
        const parsedDay = String(day).padStart(2, '0');
        const appointment = this.ormRepository.find({
            where: (includeCanceled ? [{}] : OCCUPYING).map(status => ({
                providerId,
                date: Raw(
                    (dateFieldName: string) => `to_char(${dateFieldName}, 'DD-MM-YYYY') = :dayMonthYear`,
                    { dayMonthYear: `${parsedDay}-${parsedMonth}-${year}` },
                ),
                ...status,
            })),
            relations: ['user'],
            order: {
                date:"ASC",
                canceledAt: { direction: 'DESC', nulls: 'FIRST' },
            },
        });
        
        return appointment;
    }

    public async create({ providerId, userId, date }: ICreateAppointmentDTO): Promise<Appointment>{
        const day = format(date, 'yyyy-MM-dd');
        const appointment = this.ormRepository.create({ providerId, userId, date });
        try {
            await this.transaction(async manager => {
                await lockDay(manager, providerId, day);
                // Até o fim da transação nenhum dos dois exclui a conta (veja deleteUser) nem o prestador deixa de ser
                // barbeiro (veja removeProvider).
                const users = await lockActiveUsers(manager, [providerId, userId]);
                if (!users.some(({ id }) => id === userId)) {
                    throw new InvalidSessionError();
                }
                if (!users.some(({ id, isProvider }) => id === providerId && isProvider)) {
                    throw new ProviderNotFoundError();
                }
                // Num comando depois do lock: o mesmo comando não veria o fechamento que terminou durante a espera.
                if (await manager.existsBy(ClosedDay, { providerId, day })) {
                    throw new AppointmentAlreadyBookedError();
                }
                await manager.save(appointment);
            });
        } catch (err) {
            // Outra requisição gravou o mesmo horário depois das consultas prévias do serviço.
            if (isUniqueViolation(err, UNIQUE_PROVIDER_DATE)) {
                throw new AppointmentAlreadyBookedError();
            }
            if (isUniqueViolation(err, UNIQUE_USER_DATE)) {
                throw new UserAlreadyBookedError();
            }
            throw err;
        }
        return appointment;
    }

    public async removeProvider(providerId: string, now: Date): Promise<number | undefined> {
        return this.transaction(async manager => {
            // Espera os agendamentos em andamento e segura os próximos, que bloqueiam a mesma linha em create. É o único
            // lock daqui: sem outro para esperar, não há deadlock.
            const provider = await manager.findOne(User, {
                select: { id: true },
                where: { id: providerId },
                lock: { mode: 'for_no_key_update' },
            });
            if (!provider) {
                return undefined;
            }
            // Num comando depois do lock, para ver os que terminaram durante a espera.
            const active = await manager.countBy(Appointment, { providerId, ...activeAfter(now) });
            if (active === 0) {
                await manager.update(User, { id: providerId }, { isProvider: false });
            }
            return active;
        });
    }

    public async deleteUser(id: string, password: string, now: Date): Promise<IDeletedUserDTO | undefined> {
        return this.transaction(async manager => {
            // Espera os agendamentos, fechamentos, avisos e links em andamento, que travam a mesma linha (veja lockActiveUsers),
            // e segura os próximos, que não a encontrarão mais. Sem o lock do dia: quem o segura pode esperar por esta linha.
            const user = await manager.findOne(User, {
                select: { id: true, avatar: true },
                // Equal: um null solto seria ignorado, e a conta seria excluída sem conferir a senha.
                where: { id, password: Equal(password) },
                lock: { mode: 'pessimistic_write' },
            });
            if (!user) {
                return undefined;
            }

            // Daqui em diante, em comandos depois do lock, para ver o que terminou durante a espera.
            await manager.delete(UserToken, { userId: id });
            await manager.delete(ClosedDay, { providerId: id });

            await lockInOrder(manager, Notification, [{ author_id: id }, { recipient_id: id }]);
            await manager.delete(Notification, { author_id: id });
            await manager.delete(Notification, { recipient_id: id });

            const asClient = { userId: id, ...activeAfter(now) };
            const asProvider = { providerId: id, ...activeAfter(now) };
            const canceled = await lockInOrder(manager, Appointment, [asClient, asProvider]);
            await manager.update(Appointment, asClient, { canceledAt: now });
            await manager.update(Appointment, asProvider, { canceledAt: now, canceledByProvider: true, slotReleased: true });

            await manager.update(
                User,
                { id },
                {
                    name: () => 'NULL',
                    email: () => 'NULL',
                    password: () => 'NULL',
                    avatar: () => 'NULL',
                    isProvider: false,
                    deletedAt: now,
                },
            );

            return { avatar: user.avatar, canceled: canceled.sort(byDate) };
        });
    }

    public async countActiveAfter(userId: string, date: Date): Promise<INextAppointmentsDTO> {
        const asClient = await this.ormRepository.countBy({ userId, ...activeAfter(date) });
        const asProvider = await this.ormRepository.countBy({ providerId: userId, ...activeAfter(date) });
        return { asClient, asProvider };
    }

    public async cancel(id: string, userId: string, canceledAt: Date): Promise<boolean> {
        const { affected } = await this.ormRepository.update({ id, userId, canceledAt: IsNull() }, { canceledAt });
        return affected === 1;
    }

    public async cancelByProvider(id: string, providerId: string, canceledAt: Date): Promise<boolean> {
        const { affected } = await this.ormRepository.update(
            { id, providerId, canceledAt: IsNull() },
            { canceledAt, canceledByProvider: true },
        );
        return affected === 1;
    }

    public async release(id: string, providerId: string): Promise<void> {
        await this.ormRepository.update(
            { id, providerId, canceledByProvider: true, slotReleased: false },
            { slotReleased: true },
        );
    }

    public async closeDay(providerId: string, day: string, now: Date): Promise<Pick<Appointment, 'userId' | 'date'>[]> {
        return this.transaction(async manager => {
            await lockDay(manager, providerId, day);
            const [provider] = await lockActiveUsers(manager, [providerId]);
            if (!provider) {
                throw new InvalidSessionError();
            }
            await manager.createQueryBuilder().insert().into(ClosedDay).values({ providerId, day }).orIgnore().execute();

            const active = {
                providerId,
                canceledAt: IsNull(),
                date: And(
                    MoreThan(now),
                    Raw((dateFieldName: string) => `to_char(${dateFieldName}, 'YYYY-MM-DD') = :day`, { day }),
                ),
            };
            // O lock do dia impede que surjam outros até o UPDATE.
            const canceled = await lockInOrder(manager, Appointment, active);
            await manager.update(Appointment, active, { canceledAt: now, canceledByProvider: true, slotReleased: true });
            return canceled.map(({ userId, date }) => ({ userId, date })).sort(byDate);
        });
    }

    public async reopenDay(providerId: string, day: string): Promise<void> {
        await this.ormRepository.manager.delete(ClosedDay, { providerId, day });
    }

    public async isDayClosed(providerId: string, day: string): Promise<boolean> {
        return this.ormRepository.manager.existsBy(ClosedDay, { providerId, day });
    }

    public async findClosedDaysInMonth({ providerId, month, year }: IFindAllInMonthFromProviderDTO): Promise<string[]> {
        const nextMonth = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
        const days = await this.ormRepository.manager
            .createQueryBuilder(ClosedDay, 'closed')
            .select(`to_char(closed.day, 'YYYY-MM-DD')`, 'day')
            .where({ providerId })
            // Por intervalo, para usar o índice.
            .andWhere('closed.day >= :start AND closed.day < :end', {
                start: formatDay({ year, month, day: 1 }),
                end: formatDay({ ...nextMonth, day: 1 }),
            })
            .orderBy('closed.day')
            .getRawMany<{ day: string }>();
        return days.map(({ day }) => day);
    }

    // Nível fixo: num mais alto, a consulta depois do lock ainda veria o banco como estava antes da espera.
    private transaction<T>(run: (manager: EntityManager) => Promise<T>): Promise<T> {
        return this.ormRepository.manager.transaction('READ COMMITTED', run);
    }
}

export default AppointmentsRepository;
