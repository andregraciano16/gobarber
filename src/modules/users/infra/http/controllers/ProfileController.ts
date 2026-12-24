import { Request, Response } from 'express';
import { container } from 'tsyringe';
import { instanceToInstance } from 'class-transformer';

import UpdateProfileService from '@modules/users/services/UpdateProfileService';
import ShowProfileService from '@modules/users/services/ShowProfileService';

export default class ProfileController {

    public async show(request: Request, response: Response): Promise<Response> {
        const userId = request.user.id;

        const showProfile = container.resolve(ShowProfileService);

        const user = await showProfile.execute({ userId });

        return response.json(instanceToInstance(user));
    }

    public async update(request: Request, response: Response): Promise<Response> {
        const userId = request.user.id;
        const { name, email, password, oldPassword } = request.body;

        const updateProfile = container.resolve(UpdateProfileService);

        const { user, token } = await updateProfile.execute({
            userId,
            name,
            email,
            password,
            oldPassword,
            ip: request.ip,
        });

        // Sem troca de senha o token é undefined e não aparece no JSON.
        return response.json({ ...instanceToInstance(user), token });
    }
}
