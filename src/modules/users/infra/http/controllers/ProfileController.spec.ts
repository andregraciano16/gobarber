import 'reflect-metadata';
import { Request, Response } from 'express';
import { container } from 'tsyringe';

import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import FakeAttemptLimiterProvider from '@shared/container/providers/AttemptLimiterProvider/fakes/FakeAttemptLimiterProvider';
import FakeHashProvider from '@modules/users/providers/HashProvider/fakes/FakeHashProvider';
import FakeUserRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import FakeUserTokenRepository from '@modules/users/repositories/fakes/FakeUserTokenRepository';
import ProfileController from './ProfileController';

describe('ProfileController', () => {
    let userId: string;
    let fakeUserRepository: FakeUserRepository;

    // O corpo como o cliente recebe, depois de virar JSON.
    const call = async (action: 'show' | 'update', body = {}) => {
        const json = jest.fn();
        await new ProfileController()[action](
            { user: { id: userId }, body, ip: '203.0.113.1' } as Request,
            { json } as unknown as Response,
        );
        return JSON.parse(JSON.stringify(json.mock.calls[0][0]));
    };

    beforeEach(async () => {
        fakeUserRepository = new FakeUserRepository();
        container.registerInstance('UserRepository', fakeUserRepository);
        container.registerInstance('UserTokenRepository', new FakeUserTokenRepository());
        container.registerInstance('HashProvider', new FakeHashProvider());
        container.registerInstance('CacheProvider', new FakeCacheProvider());
        container.registerInstance('AttemptLimiterProvider', new FakeAttemptLimiterProvider());
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        userId = user.id;
    });

    afterAll(() => {
        container.reset();
    });

    it('should return the token, but not the password, when the password changes', async () => {
        const body = await call('update', {
            name: 'John Trê',
            email: 'johndoe@exemple.com',
            oldPassword: '123456',
            password: '123123',
        });

        expect(body).toMatchObject({
            id: userId,
            name: 'John Trê',
            email: 'johndoe@exemple.com',
            avatar_url: null,
            is_provider: false,
            token: expect.any(String),
        });
        expect(body).not.toHaveProperty('password');
        expect(body).not.toHaveProperty('isProvider');
    });

    it('should return neither the token nor the password when only the name changes', async () => {
        const body = await call('update', { name: 'John Trê', email: 'johndoe@exemple.com' });

        expect(body).toMatchObject({ id: userId, name: 'John Trê', avatar_url: null });
        expect(body).not.toHaveProperty('token');
        expect(body).not.toHaveProperty('password');
    });

    it('should show the profile with the same fields as the update, without the password', async () => {
        await fakeUserRepository.update(userId, { avatar: 'avatar.png' });
        await fakeUserRepository.promoteToProvider(userId);

        const body = await call('show');

        expect(body).toEqual({
            id: userId,
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            avatar: 'avatar.png',
            avatar_url: expect.stringMatching(/\/files\/avatar\.png$/),
            is_provider: true,
            updateAt: expect.any(String),
        });
        expect(await call('update', { name: 'John Doe', email: 'johndoe@exemple.com' })).toEqual({
            ...body,
            updateAt: expect.any(String),
        });
    });
});
