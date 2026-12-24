import { Request, Response } from 'express';
import { container } from 'tsyringe';

import ListUnreadNotificationsService from '../../../services/ListUnreadNotificationsService';

export default class NotificationsController {
    public async index(request: Request, response: Response): Promise<Response> {
        const userId = request.user.id;

        const listUnreadNotifications = container.resolve(ListUnreadNotificationsService);

        const notifications = await listUnreadNotifications.execute({ userId });

        // A web consulta de tempos em tempos: uma resposta guardada esconderia os avisos novos.
        response.set('Cache-Control', 'no-store');

        return response.json(notifications);
    }
}
