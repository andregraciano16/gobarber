import User from '../infra/typeorm/entities/User';
import ICreateUserDTO from '../dtos/ICreateUserDTO';
import IFindAllProvidersDTO from '../dtos/IFindAllProvidersDTO';

// As implementações normalizam o e-mail (normalizeEmail) na busca e na gravação, e create/save lançam
// EmailAlreadyInUseError quando ele já pertence a outro usuário.
export default interface IUsersRepositories {

    findAllProviders(data?: IFindAllProvidersDTO): Promise<User[]>;
    findById(id: string): Promise<User | undefined>;
    findByEmail(email: string): Promise<User | undefined>;
    create(data: ICreateUserDTO): Promise<User>;
    save(user: User): Promise<User>;

}
