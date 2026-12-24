import { Request, Response } from 'express';
import { container } from 'tsyringe';

import CloseDayService from '../../../services/CloseDayService';
import ListClosedDaysService from '../../../services/ListClosedDaysService';
import ReopenDayService from '../../../services/ReopenDayService';

export default class ClosedDaysController {
    public async index(request: Request, response: Response): Promise<Response> {
        const providerId = request.user.id;
        const { month, year } = request.query;

        const listClosedDays = container.resolve(ListClosedDaysService);

        const days = await listClosedDays.execute({ providerId, month: Number(month), year: Number(year) });
        return response.json(days);
    }

    public async update(request: Request, response: Response): Promise<Response> {
        const providerId = request.user.id;
        const { day } = request.params;

        const closeDay = container.resolve(CloseDayService);

        await closeDay.execute({ providerId, day });

        return response.status(204).send();
    }

    public async delete(request: Request, response: Response): Promise<Response> {
        const providerId = request.user.id;
        const { day } = request.params;

        const reopenDay = container.resolve(ReopenDayService);

        await reopenDay.execute({ providerId, day });

        return response.status(204).send();
    }
}
