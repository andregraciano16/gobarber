import { Request, Response } from 'express';
import { container } from 'tsyringe';

import DeleteAccountService from '@modules/users/services/DeleteAccountService';
import ShowAccountDeletionService from '@modules/users/services/ShowAccountDeletionService';

export default class AccountDeletionController {
    public async show(request: Request, response: Response): Promise<Response> {
        const userId = request.user.id;

        const showAccountDeletion = container.resolve(ShowAccountDeletionService);

        const { asClient, asProvider } = await showAccountDeletion.execute({ userId });

        return response.json({ as_client: asClient, as_provider: asProvider });
    }

    public async create(request: Request, response: Response): Promise<Response> {
        const userId = request.user.id;
        const { password } = request.body;

        const deleteAccount = container.resolve(DeleteAccountService);

        await deleteAccount.execute({ userId, password, ip: request.ip });

        return response.status(204).send();
    }
}
