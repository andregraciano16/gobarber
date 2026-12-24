import { Request, Response } from 'express';
import { container } from 'tsyringe';

import CancelAppointmentService from '../../../services/CancelAppointmentService';

export default class CanceledAppointmentsController {
    public async update(request: Request, response: Response): Promise<Response> {
        const userId = request.user.id;
        const { id } = request.params;

        const cancelAppointment = container.resolve(CancelAppointmentService);

        await cancelAppointment.execute({ appointmentId: id, userId });

        return response.status(204).send();
    }
}
