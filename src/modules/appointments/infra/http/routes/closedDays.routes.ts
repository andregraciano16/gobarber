import { Router } from 'express';
import { celebrate, Segments } from 'celebrate';

import ensureAuthenticated from '@modules/users/infra/http/middlewares/ensureAuthenticated';
import ensureProvider from '@modules/users/infra/http/middlewares/ensureProvider';
import ClosedDaysController from '../controllers/ClosedDaysController';
import { dayText, monthQuery } from '../validations/calendarQuery';

const closedDaysRouter = Router();
const closedDaysController = new ClosedDaysController();

const dayParams = celebrate({
    [Segments.PARAMS]: {
        day: dayText,
    },
});

closedDaysRouter.use(ensureAuthenticated, ensureProvider);

closedDaysRouter.get('/',
    celebrate({
        [Segments.QUERY]: monthQuery,
    }),
    closedDaysController.index
);
closedDaysRouter.put('/:day', dayParams, closedDaysController.update);
closedDaysRouter.delete('/:day', dayParams, closedDaysController.delete);

export default closedDaysRouter;
