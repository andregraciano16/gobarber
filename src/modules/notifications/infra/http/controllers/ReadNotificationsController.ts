import { Request, Response } from 'express';
import { container } from 'tsyringe';

import MarkNotificationsAsReadService from '../../../services/MarkNotificationsAsReadService';

export default class ReadNotificationsController {
    public async update(request: Request, response: Response): Promise<Response> {
        const userId = request.user.id;
        const { ids } = request.body;

        const markNotificationsAsRead = container.resolve(MarkNotificationsAsReadService);

        await markNotificationsAsRead.execute({ ids, userId });

        return response.status(204).send();
    }
}
