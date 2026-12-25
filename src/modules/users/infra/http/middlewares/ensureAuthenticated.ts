import { Request, Response, NextFunction } from 'express';
import { container } from 'tsyringe';
import AppError from '../../../../../shared/error/AppError';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import InvalidSessionError from '@modules/users/errors/InvalidSessionError';
import { isSessionActive, readSessionToken } from '@modules/users/utils/sessionToken';

export default async function ensureAuthenticated(
    request: Request,
    response: Response,
    next: NextFunction,
): Promise<void> {
    const authHeader = request.headers.authorization;

    if (!authHeader) {
        throw new AppError('JWT token is missing', 401);
    }

    const [, token] = authHeader.split(' ');
    const session = readSessionToken(token);

    if (!session) {
        throw new InvalidSessionError();
    }

    // Uma falha do banco segue como erro 500: responder 401 faria os clientes encerrarem a sessão.
    const userRepository = container.resolve<IUserRepository>('UserRepository');
    const user = await userRepository.findById(session.userId);

    if (!user || !isSessionActive(session, user.password)) {
        throw new InvalidSessionError();
    }

    request.user = {
        id: user.id,
        // Do banco, e não do token: promover ou remover vale já na próxima requisição.
        isProvider: user.isProvider,
    };

    next();
}
