import { getYear, getMonth, getDate } from 'date-fns';
import { injectable, inject } from 'tsyringe';

import AppError from '@shared/error/AppError';
import IAppointmentsRepository from '../repositories/IAppointmentsRepository';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';
import providerAppointmentsCacheKey from '../utils/providerAppointmentsCacheKey';

interface IRequest {
    appointmentId: string;
    providerId: string;
}

@injectable()
class ReleaseAppointmentService {

    constructor(
        @inject('AppointmentsRepository')
        private appointmentsRepository: IAppointmentsRepository,

        @inject('CacheProvider')
        private cacheProvider: ICacheProvider,
    ) { }

    public async execute({ appointmentId, providerId }: IRequest): Promise<void> {
        const appointment = await this.appointmentsRepository.findById(appointmentId);

        // A mesma resposta nos dois casos, para não revelar que o agendamento de outra pessoa existe.
        if (!appointment || appointment.providerId !== providerId) {
            throw new AppError('Appointment not found', 404);
        }

        const { date, canceledAt, canceledByProvider, slotReleased } = appointment;

        if (!canceledAt) {
            throw new AppError('Only canceled appointments can be released');
        }

        // O horário já está livre. Antes do prazo: repetir o pedido não falha, mesmo que o horário já tenha começado.
        if (!canceledByProvider || slotReleased) {
            return;
        }

        if (date.getTime() <= Date.now()) {
            throw new AppError('Appointments can only be released before the scheduled time');
        }

        await this.appointmentsRepository.release(appointmentId, providerId);

        await this.cacheProvider.invalidate(
            providerAppointmentsCacheKey(providerId, {
                year: getYear(date),
                month: getMonth(date) + 1,
                day: getDate(date),
            }),
        );
    }
}

export default ReleaseAppointmentService;
