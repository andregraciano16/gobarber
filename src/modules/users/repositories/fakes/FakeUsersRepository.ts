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

    private deletedIds = new Set<string>();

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
        Object.assign(user, { id: randomUUID(), isProvider: false }, userData)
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

    public async updateAvatar(id: string, avatar: string): Promise<{ user: User; previousAvatar: string | null } | undefined> {
        const previousAvatar = this.users.find(user => user.id === id)?.avatar ?? null;
        const user = await this.update(id, { avatar });
        return user && { user, previousAvatar };
    }

    public async promoteToProvider(id: string): Promise<boolean> {
        this.setProvider(id, true);
        return this.users.some(user => user.id === id);
    }

    // No banco, quem exclui é o repositório de agendamentos, e a linha fica, sem dados.
    public deleteUser(id: string, password?: string): User | undefined {
        const deleted = this.users.find(user => user.id === id && (password === undefined || user.password === password));

        if (deleted) {
            this.users = this.users.filter(user => user !== deleted);
            this.deletedIds.add(id);
        }

        return deleted;
    }

    // Só para os outros repositórios falsos: muitos testes usam ids que não estão cadastrados.
    public isDeleted(id: string | null): boolean {
        return id !== null && this.deletedIds.has(id);
    }

    // No banco, quem remove é o repositório de agendamentos.
    public setProvider(id: string, isProvider: boolean): void {
        this.users = this.users.map(user => (user.id === id ? Object.assign(copy(user), { isProvider }) : user));
    }

    public async findAllProviders({ exceptUserId }: IFindAllProvidersDTO = {}): Promise<User[]> {
        return this.users.filter(user => user.isProvider && user.id !== exceptUserId).map(copy);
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
