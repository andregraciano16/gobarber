import { Repository, Raw, IsNull, MoreThan, QueryFailedError } from 'typeorm';
import AppDataSource from '@shared/infra/typeorm/data-source';
import IAppointmentRepository from '@modules/appointments/repositories/IAppointmentsRepository';
import AppointmentAlreadyBookedError from '@modules/appointments/errors/AppointmentAlreadyBookedError';
import UserAlreadyBookedError from '@modules/appointments/errors/UserAlreadyBookedError';
import Appointment, { UNIQUE_PROVIDER_DATE, UNIQUE_USER_DATE } from '../entities/Appointment';
import ICreateAppointmentDTO from '@modules/appointments/dtos/ICreateAppointmentDTO';
import IFindAllInMonthFromProviderDTO from '../../../dtos/IFindAllInMonthFromProviderDTO';
import IFindAllInDayFromProviderDTO from '../../../dtos/IFindAllInDayFromProviderDTO';

const PG_UNIQUE_VIOLATION = '23505';

function isUniqueViolation(err: unknown, constraintName: string): boolean {
    if (!(err instanceof QueryFailedError)) {
        return false;
    }
    const { code, constraint } = err.driverError as { code?: string; constraint?: string };
    return code === PG_UNIQUE_VIOLATION && constraint === constraintName;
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
            where: { date, providerId, canceledAt: IsNull() },
        });
        return findAppointment ?? undefined;
    }

    public async findByDateFromUser(date: Date, userId: string): Promise<Appointment | undefined> {
        const findAppointment = await this.ormRepository.findOne({
            where: { date, userId, canceledAt: IsNull() },
        });
        return findAppointment ?? undefined;
    }

    public async findAllFromUserAfter(userId: string, date: Date): Promise<Appointment[]> {
        return this.ormRepository.find({
            where: { userId, date: MoreThan(date), canceledAt: IsNull() },
            relations: ['provider'],
            order: { date: 'ASC' },
        });
    }

    public async findAllInMonthFromProvider({ providerId, month, year }: IFindAllInMonthFromProviderDTO): Promise<Appointment[]>{
        const parsedMonth = String(month).padStart(2, '0');
        const appointment = this.ormRepository.find({
            where: {
                providerId,
                date: Raw(
                    (dateFieldName: string) => `to_char(${dateFieldName}, 'MM-YYYY') = :monthYear`,
                    { monthYear: `${parsedMonth}-${year}` },
                ),
                canceledAt: IsNull(),
            }
        });
        return appointment;
    }

    public async findAllInDayFromProvider({ providerId, month, year, day, includeCanceled }: IFindAllInDayFromProviderDTO): Promise<Appointment[]>{
        
        const parsedMonth = String(month).padStart(2, '0');
        const parsedDay = String(day).padStart(2, '0');
        const appointment = this.ormRepository.find({
            where: {
                providerId,
                date: Raw(
                    (dateFieldName: string) => `to_char(${dateFieldName}, 'DD-MM-YYYY') = :dayMonthYear`,
                    { dayMonthYear: `${parsedDay}-${parsedMonth}-${year}` },
                ),
                ...(!includeCanceled && { canceledAt: IsNull() }),
            },
            relations: ['user'],
            order: {
                date:"ASC",
                canceledAt: { direction: 'DESC', nulls: 'FIRST' },
            },
        });
        
        return appointment;
    }

    public async create({ providerId, userId, date }: ICreateAppointmentDTO): Promise<Appointment>{
        const appointment = this.ormRepository.create({ providerId, userId, date });
        try {
            await this.ormRepository.save(appointment);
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

    public async cancel(id: string, userId: string, canceledAt: Date): Promise<boolean> {
        const { affected } = await this.ormRepository.update({ id, userId, canceledAt: IsNull() }, { canceledAt });
        return affected === 1;
    }
}

export default AppointmentsRepository;
