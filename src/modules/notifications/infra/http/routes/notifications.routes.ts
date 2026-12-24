import { Router } from 'express';
import { celebrate, Segments, Joi } from 'celebrate';

import ensureAuthenticated from '@modules/users/infra/http/middlewares/ensureAuthenticated';
import NotificationsController from '../controllers/NotificationsController';
import ReadNotificationsController from '../controllers/ReadNotificationsController';
import uuid from '@shared/infra/http/validations/uuid';

const notificationsRouter = Router();

notificationsRouter.use(ensureAuthenticated);

const notificationsController = new NotificationsController();
const readNotificationsController = new ReadNotificationsController();

notificationsRouter.get('/', notificationsController.index);

notificationsRouter.patch('/read',
    celebrate({
        [Segments.BODY]: {
            // Opcional no item: com required() o Joi exigiria ao menos um item de cada esquema.
            ids: Joi.array().items(uuid.optional()).min(1).max(50).required(),
        }
    }),
    readNotificationsController.update
);

export default notificationsRouter;
