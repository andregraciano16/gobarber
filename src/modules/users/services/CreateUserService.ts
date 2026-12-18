import { injectable, inject } from 'tsyringe';

import User from '../infra/typeorm/entities/User';
import AppError from '../../../shared/error/AppError';
import EmailAlreadyInUseError from '../errors/EmailAlreadyInUseError';
import IUserRepository from '../repositories/IUserRepository';
import IHashPovider from '../providers/HashProvider/models/IHashProvider';
import ICacheProvider from '@shared/container/providers/CacheProvider/models/ICacheProvider';


interface IRequest {
    name: string;
    email: string;
    password: string;
}

@injectable()
class CreateUserService {

    constructor(
        @inject('UserRepository')
        private userRepository: IUserRepository,

        @inject('HashProvider')
        private hashPovider: IHashPovider,

        @inject('CacheProvider')
        private cacheProvider: ICacheProvider,
    ) {}

    public async execute({ name, email, password }: IRequest): Promise<User> {

        const checkUserExists = await this.userRepository.findByEmail(email);

        if (checkUserExists) {
            throw new AppError('Email address already used. ');
        }

        const hashedPassword = await this.hashPovider.generateHash(password);

        const user = await this.userRepository.create({
            name,
            email,
            password: hashedPassword,
        }).catch(err => {
            // Outro cadastro gravou o mesmo e-mail depois da consulta acima.
            throw err instanceof EmailAlreadyInUseError
                ? new AppError('Email address already used. ')
                : err;
        });
        await this.cacheProvider.invalidatePrefix(`providers-list`);
        return user;
    }
}

export default CreateUserService;
