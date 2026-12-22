import IUserRepository from '@modules/users/repositories/IUserRepository';
import User from '../../infra/typeorm/entities/User';
import ICreateUserDTO from '@modules/users/dtos/ICreateUserDTO';
import IUpdateUserDTO from '@modules/users/dtos/IUpdateUserDTO';
import IFindAllProvidersDTO from '@modules/users/dtos/IFindAllProvidersDTO';
import EmailAlreadyInUseError from '@modules/users/errors/EmailAlreadyInUseError';
import normalizeEmail from '@modules/users/utils/normalizeEmail';
import { randomUUID } from 'crypto';

// Como o banco, sempre devolve cópias: alterar o usuário recebido não altera o gravado.
function copy(user: User): User {
    return Object.assign(new User(), user);
}

class FakeUsersRepository implements IUserRepository {

    private users: User[] = [];

    public async findByEmail(email: string): Promise<User | undefined> {
        const findUser = this.users.find(user => user.email === normalizeEmail(email));
        return findUser && copy(findUser);
    }

    public async findById(id: string): Promise<User | undefined> {
        const findUser = this.users.find(user => user.id === id);
        return findUser && copy(findUser);
    }

    public async create(userData: ICreateUserDTO): Promise<User> {
        const user = new User();
        Object.assign(user, { id: randomUUID() }, userData)
        this.prepareEmail(user);
        this.users.push(user);
        return copy(user);

    }

    public async update(id: string, changes: IUpdateUserDTO, currentPassword?: string): Promise<User | undefined> {
        const findIndex = this.users.findIndex(findUser => findUser.id === id);
        const stored = this.users[findIndex];

        if (!stored || (currentPassword !== undefined && stored.password !== currentPassword)) {
            return undefined;
        }

        const user = Object.assign(copy(stored), changes, { updateAt: new Date() });
        this.prepareEmail(user);
        this.users[findIndex] = user;

        return copy(user);
    }

    public async findAllProviders({ exceptUserId }: IFindAllProvidersDTO): Promise<User[]> {

        let { users } = this;

        if (exceptUserId) {
            users = this.users.filter(user => user.id !== exceptUserId);
        }

        return users.map(copy);
    }

    // Reproduz a normalização do repositório real e a restrição única do banco.
    private prepareEmail(user: User): void {
        const email = normalizeEmail(user.email);

        if (this.users.some(other => other.id !== user.id && other.email === email)) {
            throw new EmailAlreadyInUseError();
        }

        user.email = email;
    }
}

export default FakeUsersRepository;
