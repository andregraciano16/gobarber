import { Request, Response } from 'express';
import { container } from 'tsyringe';

import CreateAppointmentService from '../../../services/CreateAppointmentService';
import ListUserAppointmentsService from '../../../services/ListUserAppointmentsService';

export default class AppointmentsController {
    public async index(request: Request, response: Response): Promise<Response> {
        const userId = request.user.id;
        const includeCanceled = request.query.include_canceled === 'true';

        const listUserAppointments = container.resolve(ListUserAppointmentsService);

        const appointments = await listUserAppointments.execute({ userId, includeCanceled });
        return response.json(appointments);
    }

    public async create(request: Request, response: Response): Promise<Response> {
        const userId = request.user.id;
        const { providerId, date } = request.body;

        const createAppointment = container.resolve(CreateAppointmentService);

        const appointment = await createAppointment.execute({
            date,
            providerId,
            userId,
        });
        return response.json(appointment);
    }
}
