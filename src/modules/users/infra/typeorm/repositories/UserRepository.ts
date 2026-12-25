import { Equal, IsNull, Not, QueryFailedError, Repository } from 'typeorm';
import AppDataSource from '@shared/infra/typeorm/data-source';
import IUserRepository from '@modules/users/repositories/IUserRepository';
import EmailAlreadyInUseError from '@modules/users/errors/EmailAlreadyInUseError';
import normalizeEmail from '@modules/users/utils/normalizeEmail';
import User from '../entities/User';
import ICreateUserDTO from '@modules/users/dtos/ICreateUserDTO';
import IUpdateUserDTO from '@modules/users/dtos/IUpdateUserDTO';
import IFindAllProvidersDTO from '@modules/users/dtos/IFindAllProvidersDTO';

const PG_UNIQUE_VIOLATION = '23505';

// Identifica a violação pela chave, e não pelo nome: a restrição original de users.email teve o nome
// gerado pelo TypeORM e pode variar entre ambientes. O Postgres informa a chave no início do detalhe:
// "Key (email)=(...)" na restrição original e "Key (lower(email::text))=(...)" no índice sem caixa.
const EMAIL_KEY = /^[^(]*\((?:email|lower\(\(?email\)?::text\))\)=/;

function isEmailInUseViolation(err: unknown): boolean {
    if (!(err instanceof QueryFailedError)) {
        return false;
    }
    const { code, table, detail } = err.driverError as { code?: string; table?: string; detail?: string };
    return code === PG_UNIQUE_VIOLATION && table === 'users' && EMAIL_KEY.test(detail ?? '');
}

class UsersRepository implements IUserRepository {
    private ormRepository: Repository<User>;

    constructor() {
        this.ormRepository = AppDataSource.getRepository(User);
    }

    public async findByEmail(email: string): Promise<User | undefined> {
        const user = await this.ormRepository.findOne({
            where: { email: normalizeEmail(email) }
        });
        return user ?? undefined;
    }

    public async findById(id: string): Promise<User | undefined> {
        const user = await this.ormRepository.findOneBy({ id });
        return user ?? undefined;
    }

    public async create(userData: ICreateUserDTO): Promise<User>{
        const user = this.ormRepository.create({ ...userData, email: normalizeEmail(userData.email) });
        return this.translateEmailInUse(this.ormRepository.save(user));
    }

    public async update(id: string, changes: IUpdateUserDTO, currentPassword?: string): Promise<User | undefined> {
        const { affected } = await this.translateEmailInUse(
            this.ormRepository.update(
                // Equal: um null solto seria ignorado, e a senha deixaria de ser conferida.
                { id, deletedAt: IsNull(), ...(currentPassword !== undefined && { password: Equal(currentPassword) }) },
                changes.email === undefined ? changes : { ...changes, email: normalizeEmail(changes.email) },
            ),
        );
        return affected ? this.findById(id) : undefined;
    }

    public async updateAvatar(id: string, avatar: string): Promise<{ user: User; previousAvatar: string | null } | undefined> {
        return this.ormRepository.manager.transaction('READ COMMITTED', async manager => {
            const user = await manager.findOne(User, { where: { id }, lock: { mode: 'for_no_key_update' } });
            if (!user) {
                return undefined;
            }
            const previousAvatar = user.avatar;
            await manager.update(User, { id }, { avatar });
            return { user: await manager.findOneByOrFail(User, { id }), previousAvatar };
        });
    }

    public async promoteToProvider(id: string): Promise<boolean> {
        const { affected } = await this.ormRepository.update({ id, deletedAt: IsNull() }, { isProvider: true });
        return affected === 1;
    }

    public async findAllProviders({ exceptUserId }: IFindAllProvidersDTO = {}): Promise<User[]> {
        return this.ormRepository.find({
            where: {
                isProvider: true,
                ...(exceptUserId && { id: Not(exceptUserId) }),
            },
        });
    }

    private async translateEmailInUse<T>(write: Promise<T>): Promise<T> {
        try {
            return await write;
        } catch (err) {
            // Outra requisição gravou o mesmo e-mail depois da consulta prévia do serviço.
            if (isEmailInUseViolation(err)) {
                throw new EmailAlreadyInUseError();
            }
            throw err;
        }
    }
}

export default UsersRepository;
