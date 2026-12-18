import { QueryFailedError } from 'typeorm';

import AppDataSource from '@shared/infra/typeorm/data-source';
import EmailAlreadyInUseError from '@modules/users/errors/EmailAlreadyInUseError';
import User from '../entities/User';
import UsersRepository from './UserRepository';

jest.mock('@shared/infra/typeorm/data-source', () => ({
    __esModule: true,
    default: { getRepository: jest.fn() },
}));

const ormRepository = {
    create: jest.fn(data => ({ ...data })),
    save: jest.fn(async user => user),
    findOne: jest.fn(),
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

    it('should save the lowercase email', async () => {
        const savedEmails = captureSavedEmails();

        const user = await usersRepository.save(Object.assign(new User(), { id: 'user' }, data));

        expect(user).toMatchObject({ id: 'user', email: 'johndoe@exemple.com' });
        expect(savedEmails).toEqual(['johndoe@exemple.com']);
    });

    it.each([
        ['the original constraint', 'Key (email)=(johndoe@exemple.com) already exists.'],
        ['the case insensitive index', 'Key (lower(email::text))=(johndoe@exemple.com) already exists.'],
        ['a localized message', 'Chave (email)=(johndoe@exemple.com) já existe.'],
    ])('should translate the email unique violation of %s on create and save', async (_, detail) => {
        const failure = databaseError({ code: '23505', table: 'users', detail });

        ormRepository.save.mockRejectedValueOnce(failure);
        await expect(usersRepository.create(data)).rejects.toBeInstanceOf(EmailAlreadyInUseError);

        ormRepository.save.mockRejectedValueOnce(failure);
        await expect(
            usersRepository.save(Object.assign(new User(), data)),
        ).rejects.toBeInstanceOf(EmailAlreadyInUseError);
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

        ormRepository.save.mockRejectedValueOnce(failure);
        await expect(usersRepository.save(Object.assign(new User(), data))).rejects.toBe(failure);
    });
});
