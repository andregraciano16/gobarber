import { Router } from 'express';
import { celebrate, Segments, Joi } from 'celebrate';

import ensureAuthenticated from '@modules/users/infra/http/middlewares/ensureAuthenticated';
import ProfileController from '../controllers/ProfileController';
import AccountDeletionController from '../controllers/AccountDeletionController';

const profileRouter = Router();
const profileController = new ProfileController();
const accountDeletionController = new AccountDeletionController();

profileRouter.use(ensureAuthenticated);
profileRouter.get('/', profileController.show);
profileRouter.put('/',
    celebrate({
        [Segments.BODY]: {
            email: Joi.string().email().required(),
            name: Joi.string().max(100).required(),
            oldPassword: Joi.string(),
            password: Joi.string().min(6),
            passwordConfirmation: Joi.string().valid(Joi.ref('password')),
        }
    }),
    profileController.update);

profileRouter.get('/deletion', accountDeletionController.show);
// POST, e não DELETE: leva a senha no corpo, que alguns clientes e proxies descartam no DELETE.
profileRouter.post('/deletion',
    celebrate({
        [Segments.BODY]: {
            password: Joi.string().required(),
        }
    }),
    accountDeletionController.create);

export default profileRouter;
