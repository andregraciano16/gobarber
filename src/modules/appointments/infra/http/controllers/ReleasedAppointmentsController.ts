import { Request, Response } from 'express';
import { container } from 'tsyringe';

import ReleaseAppointmentService from '../../../services/ReleaseAppointmentService';

export default class ReleasedAppointmentsController {
    public async update(request: Request, response: Response): Promise<Response> {
        const providerId = request.user.id;
        const { id } = request.params;

        const releaseAppointment = container.resolve(ReleaseAppointmentService);

        await releaseAppointment.execute({ appointmentId: id, providerId });

        return response.status(204).send();
    }
}
