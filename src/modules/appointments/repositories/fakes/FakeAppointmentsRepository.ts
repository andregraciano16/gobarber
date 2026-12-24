import IAppointmentRepository from '@modules/appointments/repositories/IAppointmentsRepository';
import Appointment from '../../infra/typeorm/entities/Appointment';
import AppointmentAlreadyBookedError from '@modules/appointments/errors/AppointmentAlreadyBookedError';
import UserAlreadyBookedError from '@modules/appointments/errors/UserAlreadyBookedError';
import ICreateAppointmentDTO from '@modules/appointments/dtos/ICreateAppointmentDTO';
import IFindAllInMonthFromProviderDTO from '../../dtos/IFindAllInMonthFromProviderDTO';
import IFindAllInDayFromProviderDTO from '../../dtos/IFindAllInDayFromProviderDTO';

import { randomUUID } from 'crypto';
import { compareAsc, getDate, getMonth, getYear, isAfter, isEqual } from 'date-fns';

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
            !appointment.canceledAt,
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

    public async findAllFromUserAfter(userId: string, date: Date): Promise<Appointment[]> {
        return this.appointments
            .filter(appointment =>
                appointment.userId === userId &&
                isAfter(appointment.date, date) &&
                !appointment.canceledAt,
            )
            .sort((a, b) => compareAsc(a.date, b.date));
    }

    public async findAllInMonthFromProvider({ providerId, month, year }: IFindAllInMonthFromProviderDTO): Promise<Appointment[]> {
        const appointments = this.appointments.filter(appointment => {
            return (appointment.providerId === providerId &&
                getMonth(appointment.date) + 1 === month &&
                getYear(appointment.date) === year) &&
                !appointment.canceledAt
        });
        return appointments;
    }

    public async findAllInDayFromProvider({ providerId, month, year, day, includeCanceled }: IFindAllInDayFromProviderDTO): Promise<Appointment[]> {
        const appointments = this.appointments.filter(appointment => {
            return (appointment.providerId === providerId &&
                getMonth(appointment.date) + 1 === month &&
                getYear(appointment.date) === year) &&
                getDate(appointment.date) === day &&
                (includeCanceled || !appointment.canceledAt)
        });
        return appointments.sort((a, b) =>
            compareAsc(a.date, b.date) ||
            // O ativo, sem data de cancelamento, vem primeiro.
            Number(b.canceledAt ?? Infinity) - Number(a.canceledAt ?? Infinity),
        );
    }

    public async create({ providerId, userId, date }: ICreateAppointmentDTO): Promise<Appointment> {
        const alreadyBooked = this.appointments.some(
            appointment => isEqual(appointment.date, date) &&
            appointment.providerId === providerId &&
            !appointment.canceledAt,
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

        Object.assign(appointment, { id: randomUUID(), date, providerId, userId, canceledAt: null });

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
}

export default AppointmentsRepository;
