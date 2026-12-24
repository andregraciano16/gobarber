import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { Request, Response } from 'express';
import { decode, sign, SignOptions } from 'jsonwebtoken';
import { container } from 'tsyringe';

import authConfig from '@config/auth';
import FakeUserRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import { createSessionToken } from '@modules/users/utils/sessionToken';
import User from '@modules/users/infra/typeorm/entities/User';
import ensureAuthenticated from './ensureAuthenticated';

const invalid = { message: 'Invalid JWT token', statusCode: 401 };

describe('ensureAuthenticated', () => {
    let fakeUserRepository: FakeUserRepository;
    let user: User;
    let next: jest.Mock;

    const authenticate = async (authorization?: string) => {
        const request = { headers: { authorization } } as Request;
        await ensureAuthenticated(request, {} as Response, next);
        return request.user;
    };

    const signToken = (payload: object, options: SignOptions = {}, secret = authConfig.jwt.secret) =>
        sign(payload, secret, { algorithm: 'HS256', subject: user.id, expiresIn: '1d', ...options });

    const passwordKeyOf = (token: string) =>
        JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).passwordKey;

    beforeEach(async () => {
        fakeUserRepository = new FakeUserRepository();
        container.registerInstance('UserRepository', fakeUserRepository);
        user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: 'current-hash',
        });
        next = jest.fn();
    });

    afterAll(() => {
        container.reset();
    });

    it('should continue only with the user id and whether it is a provider in the request', async () => {
        await expect(authenticate(`Bearer ${createSessionToken(user.id, 'current-hash')}`))
            .resolves.toEqual({ id: user.id, isProvider: false });

        expect(next).toHaveBeenCalledTimes(1);
        expect(next).toHaveBeenCalledWith();
    });

    it('should read whether it is a provider from the database on each request, with a single query', async () => {
        const token = createSessionToken(user.id, 'current-hash');
        const findById = jest.spyOn(fakeUserRepository, 'findById');

        for (const isProvider of [true, false]) {
            fakeUserRepository.setProvider(user.id, isProvider);
            await expect(authenticate(`Bearer ${token}`)).resolves.toEqual({ id: user.id, isProvider });
        }

        expect(findById).toHaveBeenCalledTimes(2);
        expect(JSON.stringify(decode(token))).not.toMatch(/provider/i);
    });

    it('should refuse a request without the header', async () => {
        await expect(authenticate()).rejects.toMatchObject({ message: 'JWT token is missing', statusCode: 401 });
        expect(next).not.toHaveBeenCalled();
    });

    it.each<[string, () => string]>([
        ['issued before the password change', () => createSessionToken(user.id, 'old-hash')],
        ['of a non-existing user', () => createSessionToken(randomUUID(), 'current-hash')],
        ['with the key of another user', () => signToken({
            passwordKey: passwordKeyOf(createSessionToken(randomUUID(), 'current-hash')),
        })],
    ])('should refuse a token %s', async (_, createToken) => {
        await expect(authenticate(`Bearer ${createToken()}`)).rejects.toMatchObject(invalid);
        expect(next).not.toHaveBeenCalled();
    });

    it.each<[string, () => string]>([
        ['with a shorter key', () => signToken({ passwordKey: 'abc' })],
        ['with a key of the same length in characters, but not in bytes', () => signToken({
            passwordKey: 'é'.repeat(64),
        })],
    ])('should refuse a token %s', async (_, createToken) => {
        await expect(authenticate(`Bearer ${createToken()}`)).rejects.toMatchObject(invalid);
        expect(next).not.toHaveBeenCalled();
    });

    it.each<[string, () => string]>([
        ['without the key, from the previous version', () => signToken({})],
        ['with a key that is not a text', () => signToken({ passwordKey: { length: 64 } })],
        ['whose sub is not a uuid', () => createSessionToken('not-a-uuid', 'current-hash')],
        ['without sub', () => sign({ passwordKey: 'abc' }, authConfig.jwt.secret)],
        ['whose payload is a text', () => sign('text', authConfig.jwt.secret)],
        ['expired', () => signToken({
            passwordKey: passwordKeyOf(createSessionToken(user.id, 'current-hash')),
        }, { expiresIn: -1 })],
        ['signed with another secret', () => signToken({
            passwordKey: passwordKeyOf(createSessionToken(user.id, 'current-hash')),
        }, {}, 'another-secret')],
        ['signed with another algorithm', () => signToken({
            passwordKey: passwordKeyOf(createSessionToken(user.id, 'current-hash')),
        }, { algorithm: 'HS512' })],
        ['malformed', () => 'garbage'],
        ['empty', () => ''],
    ])('should refuse, without querying the database, a token %s', async (_, createToken) => {
        const findById = jest.spyOn(fakeUserRepository, 'findById');

        await expect(authenticate(`Bearer ${createToken()}`)).rejects.toMatchObject(invalid);

        expect(findById).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });

    it('should refuse a header without the token', async () => {
        await expect(authenticate('Bearer')).rejects.toMatchObject(invalid);
    });

    it('should pass on a database failure instead of answering 401', async () => {
        const failure = new Error('database unavailable');
        jest.spyOn(fakeUserRepository, 'findById').mockRejectedValueOnce(failure);

        await expect(authenticate(`Bearer ${createSessionToken(user.id, 'current-hash')}`)).rejects.toBe(failure);
        expect(next).not.toHaveBeenCalled();
    });
});
