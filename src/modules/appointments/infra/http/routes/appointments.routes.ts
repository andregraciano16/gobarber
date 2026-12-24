import { Router } from 'express';
import { celebrate, Segments, Joi } from 'celebrate';

import ensureAuthenticated from '../../../../users/infra/http/middlewares/ensureAuthenticated';
import ensureProvider from '../../../../users/infra/http/middlewares/ensureProvider';
import AppointmentsController from '../controllers/AppointmentsController';
import ProviderAppointmentsController from '../controllers/ProviderAppointmentsController';
import CanceledAppointmentsController from '../controllers/CanceledAppointmentsController';
import ReleasedAppointmentsController from '../controllers/ReleasedAppointmentsController';
import { dayQuery } from '../validations/calendarQuery';
import uuid from '@shared/infra/http/validations/uuid';

const appointmentsRouter = Router();

appointmentsRouter.use(ensureAuthenticated);

const appointmentsController = new AppointmentsController();
const providerAppointmentsController = new ProviderAppointmentsController();
const canceledAppointmentsController = new CanceledAppointmentsController();
const releasedAppointmentsController = new ReleasedAppointmentsController();

appointmentsRouter.get('/',
    celebrate({
        // Parâmetros extras continuam ignorados.
        [Segments.QUERY]: Joi.object({
            include_canceled: Joi.string().valid('true', 'false'),
        }).unknown(),
    }),
    appointmentsController.index
);

appointmentsRouter.post('/',
    celebrate({
        [Segments.BODY]: {
            providerId: uuid,
            // O mesmo limite das consultas de agenda e disponibilidade: até o ano 9999, no fuso do negócio.
            date: Joi.date().less(new Date(10000, 0)).required()
        }
    }),
    appointmentsController.create
 );
appointmentsRouter.get('/me',
    ensureProvider,
    celebrate({
        [Segments.QUERY]: dayQuery,
    }),
    providerAppointmentsController.index
);

appointmentsRouter.patch('/:id/cancel',
    celebrate({
        [Segments.PARAMS]: {
            id: uuid,
        }
    }),
    canceledAppointmentsController.update
);

appointmentsRouter.patch('/:id/release',
    celebrate({
        [Segments.PARAMS]: {
            id: uuid,
        }
    }),
    releasedAppointmentsController.update
);

export default appointmentsRouter;
