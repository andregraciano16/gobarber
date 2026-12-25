import { Equal, getMetadataArgsStorage, IsNull, Not, QueryFailedError } from 'typeorm';

import AppDataSource from '@shared/infra/typeorm/data-source';
import EmailAlreadyInUseError from '@modules/users/errors/EmailAlreadyInUseError';
import User from '../entities/User';
import UsersRepository from './UserRepository';

jest.mock('@shared/infra/typeorm/data-source', () => ({
    __esModule: true,
    default: { getRepository: jest.fn() },
}));

const manager: Record<string, jest.Mock> = {
    findOne: jest.fn(),
    findOneByOrFail: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn((_, run) => run(manager)),
};

const ormRepository = {
    manager,
    create: jest.fn(data => ({ ...data })),
    save: jest.fn(async user => user),
    find: jest.fn(),
    findOne: jest.fn(),
    findOneBy: jest.fn(),
    update: jest.fn(async () => ({ affected: 1 })),
};

const data = { name: 'John Doe', email: 'JohnDoe@Exemple.com', password: '123456' };

function databaseError(driverError: { code: string; table?: string; detail?: string }): QueryFailedError {
    return new QueryFailedError(
        'INSERT INTO "users"',
        [],
        Object.assign(new Error('database error'), driverError),
    );
}

// O jest guarda a referência do usuário, que pode mudar depois: copia o e-mail no momento da gravação.
function captureSavedEmails(): string[] {
    const emails: string[] = [];
    ormRepository.save.mockImplementationOnce(async user => {
        emails.push(user.email);
        return user;
    });
    return emails;
}

describe('UsersRepository', () => {
    let usersRepository: UsersRepository;

    beforeEach(() => {
        (AppDataSource.getRepository as jest.Mock).mockReturnValue(ormRepository);
        usersRepository = new UsersRepository();
    });

    it('should search by the lowercase email', async () => {
        ormRepository.findOne.mockResolvedValueOnce(null);

        await expect(usersRepository.findByEmail('JohnDoe@Exemple.com')).resolves.toBeUndefined();

        expect(ormRepository.findOne).toHaveBeenCalledWith({ where: { email: 'johndoe@exemple.com' } });
    });

    it('should create and return the user with the lowercase email', async () => {
        const savedEmails = captureSavedEmails();

        const user = await usersRepository.create(data);

        expect(user).toEqual({ ...data, email: 'johndoe@exemple.com' });
        expect(savedEmails).toEqual(['johndoe@exemple.com']);
    });

    it('should update only the given fields, with the lowercase email, and return the stored user', async () => {
        const stored = { ...data, id: 'user' };
        ormRepository.findOneBy.mockResolvedValue(stored);

        await expect(usersRepository.update('user', { avatar: 'avatar.jpg' })).resolves.toBe(stored);
        await expect(usersRepository.update('user', { email: 'JohnDoe@Exemple.com' })).resolves.toBe(stored);

        expect(ormRepository.update.mock.calls).toEqual([
            [{ id: 'user', deletedAt: IsNull() }, { avatar: 'avatar.jpg' }],
            [{ id: 'user', deletedAt: IsNull() }, { email: 'johndoe@exemple.com' }],
        ]);
        expect(ormRepository.save).not.toHaveBeenCalled();
    });

    // Quem filtra as buscas e as relações é o TypeORM: sem o decorador, a conta excluída voltaria a aparecer.
    it('should hide the deleted accounts from every search', () => {
        const columns = getMetadataArgsStorage().columns.filter(({ target }) => target === User);

        expect(columns.find(({ propertyName }) => propertyName === 'deletedAt')).toMatchObject({
            mode: 'deleteDate',
            options: { name: 'deleted_at' },
        });
    });

    it('should read the previous avatar from the locked row before changing it', async () => {
        const updated = { ...data, id: 'user', avatar: 'new.jpg' };
        manager.findOne.mockResolvedValueOnce({ ...data, id: 'user', avatar: 'old.jpg' });
        manager.findOneByOrFail.mockResolvedValueOnce(updated);

        await expect(usersRepository.updateAvatar('user', 'new.jpg')).resolves.toEqual({
            user: updated,
            previousAvatar: 'old.jpg',
        });

        expect(manager.transaction).toHaveBeenCalledWith('READ COMMITTED', expect.any(Function));
        expect(manager.findOne).toHaveBeenCalledWith(User, { where: { id: 'user' }, lock: { mode: 'for_no_key_update' } });
        expect(manager.update.mock.calls).toEqual([[User, { id: 'user' }, { avatar: 'new.jpg' }]]);
    });

    it('should not save the avatar of a missing user', async () => {
        manager.findOne.mockResolvedValueOnce(null);

        await expect(usersRepository.updateAvatar('user', 'new.jpg')).resolves.toBeUndefined();

        expect(manager.update).not.toHaveBeenCalled();
    });

    it('should promote and list only the providers', async () => {
        const providers = [{ ...data, id: 'provider' }];
        ormRepository.find.mockResolvedValue(providers);

        await expect(usersRepository.promoteToProvider('user')).resolves.toBe(true);
        ormRepository.update.mockResolvedValueOnce({ affected: 0 });
        await expect(usersRepository.promoteToProvider('deleted')).resolves.toBe(false);
        await expect(usersRepository.findAllProviders()).resolves.toBe(providers);
        await expect(usersRepository.findAllProviders({ exceptUserId: 'user' })).resolves.toBe(providers);

        expect(ormRepository.update.mock.calls).toEqual([
            [{ id: 'user', deletedAt: IsNull() }, { isProvider: true }],
            [{ id: 'deleted', deletedAt: IsNull() }, { isProvider: true }],
        ]);
        expect(ormRepository.find.mock.calls).toEqual([
            [{ where: { isProvider: true } }],
            [{ where: { isProvider: true, id: Not('user') } }],
        ]);
    });

    it('should tell when no user has the id and the current password', async () => {
        ormRepository.update.mockResolvedValueOnce({ affected: 0 });

        await expect(usersRepository.update('user', { password: 'new-hash' }, 'old-hash')).resolves.toBeUndefined();

        expect(ormRepository.update).toHaveBeenCalledWith(
            { id: 'user', deletedAt: IsNull(), password: Equal('old-hash') },
            { password: 'new-hash' },
        );
    });

    it.each([
        ['the original constraint', 'Key (email)=(johndoe@exemple.com) already exists.'],
        ['the case insensitive index', 'Key (lower(email::text))=(johndoe@exemple.com) already exists.'],
        ['a localized message', 'Chave (email)=(johndoe@exemple.com) já existe.'],
    ])('should translate the email unique violation of %s on create and update', async (_, detail) => {
        const failure = databaseError({ code: '23505', table: 'users', detail });

        ormRepository.save.mockRejectedValueOnce(failure);
        await expect(usersRepository.create(data)).rejects.toBeInstanceOf(EmailAlreadyInUseError);

        ormRepository.update.mockRejectedValueOnce(failure);
        await expect(usersRepository.update('user', data)).rejects.toBeInstanceOf(EmailAlreadyInUseError);
    });

    it.each([
        [
            'a unique violation of another column',
            databaseError({ code: '23505', table: 'users', detail: 'Key (id)=(1) already exists.' }),
        ],
        [
            'a unique violation of another column whose value looks like the email key',
            databaseError({ code: '23505', table: 'users', detail: 'Key (name)=((email)=(x)) already exists.' }),
        ],
        [
            'a unique violation of another table',
            databaseError({ code: '23505', table: 'others', detail: 'Key (email)=(a@b.com) already exists.' }),
        ],
        ['a unique violation without detail', databaseError({ code: '23505', table: 'users' })],
        [
            'another code on the email key',
            databaseError({ code: '23503', table: 'users', detail: 'Key (email)=(a@b.com) is not present.' }),
        ],
        ['a non database error', new Error('connection lost')],
    ])('should rethrow %s unchanged', async (_, failure) => {
        ormRepository.save.mockRejectedValueOnce(failure);
        await expect(usersRepository.create(data)).rejects.toBe(failure);

        ormRepository.update.mockRejectedValueOnce(failure);
        await expect(usersRepository.update('user', data)).rejects.toBe(failure);
    });
});
