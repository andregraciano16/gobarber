import IAppointmentRepository from '@modules/appointments/repositories/IAppointmentsRepository';
import Appointment from '../../infra/typeorm/entities/Appointment';
import AppointmentAlreadyBookedError from '@modules/appointments/errors/AppointmentAlreadyBookedError';
import ProviderNotFoundError from '@modules/appointments/errors/ProviderNotFoundError';
import UserAlreadyBookedError from '@modules/appointments/errors/UserAlreadyBookedError';
import InvalidSessionError from '@modules/users/errors/InvalidSessionError';
import FakeUsersRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import ICreateAppointmentDTO from '@modules/appointments/dtos/ICreateAppointmentDTO';
import IFindAllInMonthFromProviderDTO from '../../dtos/IFindAllInMonthFromProviderDTO';
import IFindAllInDayFromProviderDTO from '../../dtos/IFindAllInDayFromProviderDTO';
import IDeletedUserDTO from '../../dtos/IDeletedUserDTO';
import INextAppointmentsDTO from '../../dtos/INextAppointmentsDTO';
import { formatDay } from '../../utils/day';

import { randomUUID } from 'crypto';
import { compareAsc, format, getDate, getMonth, getYear, isAfter, isBefore, isEqual } from 'date-fns';

// O cancelado pelo prestador continua ocupando o horário dele, até ser liberado.
const isOccupying = ({ canceledAt, canceledByProvider, slotReleased }: Appointment) =>
    !canceledAt || (canceledByProvider && !slotReleased);

const dayOf = (date: Date) => format(date, 'yyyy-MM-dd');

// No mesmo horário, o ativo (sem data de cancelamento) vem primeiro e depois o cancelado mais recente.
const compareByDate = (a: Appointment, b: Appointment) =>
    compareAsc(a.date, b.date) || Number(b.canceledAt ?? Infinity) - Number(a.canceledAt ?? Infinity);

class AppointmentsRepository implements IAppointmentRepository {

    private appointments: Appointment[] = [];

    private closedDays: Array<{ providerId: string; day: string }> = [];

    // Sem os usuários, não confere se o prestador é barbeiro nem se alguém excluiu a conta.
    constructor(private users?: FakeUsersRepository) { }

    // Como o banco, devolve uma cópia: o que outra requisição grava depois não aparece nela.
    public async findById(id: string): Promise<Appointment | undefined> {
        const findAppointment = this.appointments.find(appointment => appointment.id === id);
        return findAppointment && Object.assign(new Appointment(), findAppointment);
    }

    public async findByDate(date: Date, provider_id: string): Promise<Appointment | undefined> {
        const findAppointment = this.appointments.find(
            appointment => isEqual(appointment.date, date) &&
            appointment.providerId === provider_id &&
            isOccupying(appointment),
        );
        return findAppointment;
    }

    public async findByDateFromUser(date: Date, userId: string): Promise<Appointment | undefined> {
        const findAppointment = this.appointments.find(
            appointment => isEqual(appointment.date, date) &&
            appointment.userId === userId &&
            !appointment.canceledAt,
        );
        return findAppointment;
    }

    public async findAllFromUserAfter(userId: string, date: Date, canceledByProviderFrom?: Date): Promise<Appointment[]> {
        return this.appointments
            .filter(appointment =>
                appointment.userId === userId &&
                (appointment.canceledAt
                    ? canceledByProviderFrom && appointment.canceledByProvider && !isBefore(appointment.date, canceledByProviderFrom)
                    : isAfter(appointment.date, date)),
            )
            .sort(compareByDate);
    }

    public async findAllInMonthFromProvider({ providerId, month, year }: IFindAllInMonthFromProviderDTO): Promise<Appointment[]> {
        const appointments = this.appointments.filter(appointment => {
            return (appointment.providerId === providerId &&
                getMonth(appointment.date) + 1 === month &&
                getYear(appointment.date) === year) &&
                isOccupying(appointment)
        });
        return appointments;
    }

    public async findAllInDayFromProvider({ providerId, month, year, day, includeCanceled }: IFindAllInDayFromProviderDTO): Promise<Appointment[]> {
        const appointments = this.appointments.filter(appointment => {
            return (appointment.providerId === providerId &&
                getMonth(appointment.date) + 1 === month &&
                getYear(appointment.date) === year) &&
                getDate(appointment.date) === day &&
                (includeCanceled || isOccupying(appointment))
        });
        return appointments.sort(compareByDate);
    }

    public async create({ providerId, userId, date }: ICreateAppointmentDTO): Promise<Appointment> {
        if (this.users?.isDeleted(userId)) {
            throw new InvalidSessionError();
        }

        if (this.users && !(await this.users.findById(providerId))?.isProvider) {
            throw new ProviderNotFoundError();
        }

        const alreadyBooked = this.appointments.some(
            appointment => isEqual(appointment.date, date) &&
            appointment.providerId === providerId &&
            isOccupying(appointment),
        );

        if (alreadyBooked || this.isClosed(providerId, dayOf(date))) {
            throw new AppointmentAlreadyBookedError();
        }

        const userAlreadyBooked = this.appointments.some(
            appointment => isEqual(appointment.date, date) &&
            appointment.userId === userId &&
            !appointment.canceledAt,
        );

        if (userAlreadyBooked) {
            throw new UserAlreadyBookedError();
        }

        const appointment = new Appointment();

        Object.assign(appointment, {
            id: randomUUID(),
            date,
            providerId,
            userId,
            canceledAt: null,
            canceledByProvider: false,
            slotReleased: false,
        });

        this.appointments.push(appointment);

        return appointment;
    }

    public async removeProvider(providerId: string, now: Date): Promise<number | undefined> {
        if (this.users?.isDeleted(providerId)) {
            return undefined;
        }

        const active = this.activeAfter(now).filter(appointment => appointment.providerId === providerId).length;

        if (active === 0) {
            this.users?.setProvider(providerId, false);
        }

        return active;
    }

    // Os links de senha e os avisos, no banco apagados junto, ficam nos repositórios deles.
    public async deleteUser(id: string, password: string, now: Date): Promise<IDeletedUserDTO | undefined> {
        const user = this.users?.deleteUser(id, password);

        if (!user) {
            return undefined;
        }

        const canceled = this.activeAfter(now).filter(({ userId, providerId }) => [userId, providerId].includes(id));

        canceled.forEach(appointment =>
            Object.assign(
                appointment,
                { canceledAt: now },
                appointment.providerId === id && { canceledByProvider: true, slotReleased: true },
            ),
        );
        this.closedDays = this.closedDays.filter(({ providerId }) => providerId !== id);

        return { avatar: user.avatar ?? null, canceled: canceled.sort(compareByDate) };
    }

    public async countActiveAfter(id: string, date: Date): Promise<INextAppointmentsDTO> {
        const active = this.activeAfter(date);
        return {
            asClient: active.filter(({ userId }) => userId === id).length,
            asProvider: active.filter(({ providerId }) => providerId === id).length,
        };
    }

    public async cancel(id: string, userId: string, canceledAt: Date): Promise<boolean> {
        const active = this.appointments.find(
            appointment => appointment.id === id &&
            appointment.userId === userId &&
            !appointment.canceledAt,
        );

        if (!active) {
            return false;
        }

        active.canceledAt = canceledAt;

        return true;
    }

    public async cancelByProvider(id: string, providerId: string, canceledAt: Date): Promise<boolean> {
        const active = this.appointments.find(
            appointment => appointment.id === id &&
            appointment.providerId === providerId &&
            !appointment.canceledAt,
        );

        if (!active) {
            return false;
        }

        Object.assign(active, { canceledAt, canceledByProvider: true });

        return true;
    }

    public async release(id: string, providerId: string): Promise<void> {
        const canceled = this.appointments.find(
            appointment => appointment.id === id &&
            appointment.providerId === providerId &&
            appointment.canceledByProvider,
        );

        if (canceled) {
            canceled.slotReleased = true;
        }
    }

    public async closeDay(providerId: string, day: string, now: Date): Promise<Pick<Appointment, 'userId' | 'date'>[]> {
        if (this.users?.isDeleted(providerId)) {
            throw new InvalidSessionError();
        }

        if (!this.isClosed(providerId, day)) {
            this.closedDays.push({ providerId, day });
        }

        const canceled = this.activeAfter(now).filter(
            appointment => appointment.providerId === providerId && dayOf(appointment.date) === day,
        );

        canceled.forEach(appointment =>
            Object.assign(appointment, { canceledAt: now, canceledByProvider: true, slotReleased: true }),
        );

        return canceled.sort(compareByDate).map(({ userId, date }) => ({ userId, date }));
    }

    public async reopenDay(providerId: string, day: string): Promise<void> {
        this.closedDays = this.closedDays.filter(closed => closed.providerId !== providerId || closed.day !== day);
    }

    public async isDayClosed(providerId: string, day: string): Promise<boolean> {
        return this.isClosed(providerId, day);
    }

    public async findClosedDaysInMonth({ providerId, month, year }: IFindAllInMonthFromProviderDTO): Promise<string[]> {
        const firstDay = formatDay({ year, month, day: 1 });
        return this.closedDays
            .filter(closed => closed.providerId === providerId && closed.day.slice(0, 7) === firstDay.slice(0, 7))
            .map(({ day }) => day)
            .sort();
    }

    private activeAfter(date: Date): Appointment[] {
        return this.appointments.filter(appointment => isAfter(appointment.date, date) && !appointment.canceledAt);
    }

    private isClosed(providerId: string, day: string): boolean {
        return this.closedDays.some(closed => closed.providerId === providerId && closed.day === day);
    }
}

export default AppointmentsRepository;
