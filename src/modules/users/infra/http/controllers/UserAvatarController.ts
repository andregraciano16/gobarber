import { Request, Response } from 'express';
import { container } from 'tsyringe';
import { instanceToInstance } from 'class-transformer';


import AppError from '@shared/error/AppError';
import UpdateUserServiceAvatar from '@modules/users/services/UpdateUserServiceAvatar';

export default class UserAvatarController {
    public async update(request: Request, response: Response): Promise<Response> {
        if (!request.file) {
            throw new AppError('Avatar file is required');
        }

        const updateUserServiceAvatar = container.resolve(UpdateUserServiceAvatar);
        const user = await updateUserServiceAvatar.execute({
            userId: request.user.id,
            avatarFilename: request.file.filename,
        });

        return response.json(instanceToInstance(user));
    }
}
