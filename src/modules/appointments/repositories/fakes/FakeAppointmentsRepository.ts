import IAppointmentRepository from '@modules/appointments/repositories/IAppointmentsRepository';
import Appointment from '../../infra/typeorm/entities/Appointment';
import AppointmentAlreadyBookedError from '@modules/appointments/errors/AppointmentAlreadyBookedError';
import UserAlreadyBookedError from '@modules/appointments/errors/UserAlreadyBookedError';
import ICreateAppointmentDTO from '@modules/appointments/dtos/ICreateAppointmentDTO';
import IFindAllInMonthFromProviderDTO from '../../dtos/IFindAllInMonthFromProviderDTO';
import IFindAllInDayFromProviderDTO from '../../dtos/IFindAllInDayFromProviderDTO';

import { randomUUID } from 'crypto';
import { compareAsc, getDate, getMonth, getYear, isAfter, isBefore, isEqual } from 'date-fns';

// O cancelado pelo prestador continua ocupando o horário dele.
const isOccupying = ({ canceledAt, canceledByProvider }: Appointment) => !canceledAt || canceledByProvider;

// No mesmo horário, o ativo (sem data de cancelamento) vem primeiro e depois o cancelado mais recente.
const compareByDate = (a: Appointment, b: Appointment) =>
    compareAsc(a.date, b.date) || Number(b.canceledAt ?? Infinity) - Number(a.canceledAt ?? Infinity);

class AppointmentsRepository implements IAppointmentRepository {

    private appointments: Appointment[] = [];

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
        const alreadyBooked = this.appointments.some(
            appointment => isEqual(appointment.date, date) &&
            appointment.providerId === providerId &&
            isOccupying(appointment),
        );

        if (alreadyBooked) {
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

        Object.assign(appointment, { id: randomUUID(), date, providerId, userId, canceledAt: null, canceledByProvider: false });

        this.appointments.push(appointment);

        return appointment;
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
}

export default AppointmentsRepository;
