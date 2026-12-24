import { Router } from 'express';
import { celebrate, Segments } from 'celebrate';

import ensureAuthenticated from '@modules/users/infra/http/middlewares/ensureAuthenticated';
import ProvidersController from '../controllers/ProvidersController';
import ProviderMonthAvailabilityController from '../controllers/ProviderMonthAvailabilityController';
import ProviderDayAvailabilityController from '../controllers/ProviderDayAvailabilityController';
import { dayQuery, monthQuery } from '../validations/calendarQuery';
import uuid from '@shared/infra/http/validations/uuid';

const providersRouter = Router();
const providersController = new ProvidersController();
const providerMonthAvailabilityController = new ProviderMonthAvailabilityController();
const providerDayAvailabilityController = new ProviderDayAvailabilityController();

providersRouter.use(ensureAuthenticated);
providersRouter.get('/', providersController.index);
providersRouter.get(
    '/:providerId/month-availability',
    celebrate({
        [Segments.PARAMS]: {
            providerId: uuid,
        },
        [Segments.QUERY]: monthQuery,
    }),
    providerMonthAvailabilityController.index);

providersRouter.get(
    '/:providerId/day-availability',
    celebrate({
        [Segments.PARAMS]: {
            providerId: uuid,
        },
        [Segments.QUERY]: dayQuery,
    }),
    providerDayAvailabilityController.index);


export default providersRouter;
