import 'reflect-metadata';
import 'express-async-errors';
import { randomUUID } from 'crypto';
import { AddressInfo } from 'net';
import { Server } from 'http';
import express, { NextFunction, Request, Response } from 'express';
import { container } from 'tsyringe';

import FakeUserRepository from '@modules/users/repositories/fakes/FakeUsersRepository';
import { createSessionToken } from '@modules/users/utils/sessionToken';
import routes from '.';

const id = randomUUID();
const protectedRoutes = [
    ['GET', '/profile'],
    ['PUT', '/profile'],
    ['GET', '/profile/deletion'],
    ['POST', '/profile/deletion'],
    ['PATCH', '/users/avatar'],
    ['POST', '/appointments'],
    ['GET', '/appointments'],
    ['PATCH', `/appointments/${id}/cancel`],
    ['PATCH', `/appointments/${id}/release`],
    ['GET', '/appointments/me'],
    ['GET', '/closed-days'],
    ['PUT', '/closed-days/2026-12-29'],
    ['DELETE', '/closed-days/2026-12-29'],
    ['GET', '/providers'],
    ['GET', `/providers/${id}/month-availability`],
    ['GET', `/providers/${id}/day-availability`],
    ['GET', '/notifications'],
    ['PATCH', '/notifications/read'],
];

const providerRoutes = ['GET /appointments/me', 'GET /closed-days', 'PUT /closed-days/2026-12-29', 'DELETE /closed-days/2026-12-29'];

describe('protected routes', () => {
    let users: FakeUserRepository;
    let userId: string;
    let server: Server;
    let oldTokens: string[];
    let currentToken: string;
    let otherUserToken: string;

    const statusOf = async (method: string, path: string, token: string) => {
        const { port } = server.address() as AddressInfo;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
            method,
            headers: { Authorization: `Bearer ${token}`, Connection: 'close' },
        });
        await response.text();
        return response.status;
    };

    beforeAll(done => {
        const app = express();
        app.use(express.json());
        app.use(routes);
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        app.use((err: { statusCode?: number }, request: Request, response: Response, next: NextFunction) => {
            response.status(err.statusCode ?? 500).end();
        });
        server = app.listen(0, '127.0.0.1', done);
    });

    afterAll(done => {
        container.reset();
        server.close(done);
    });

    beforeAll(async () => {
        users = new FakeUserRepository();
        container.registerInstance('UserRepository', users);
        const user = await users.create({ name: 'A', email: 'a@example.com', password: 'old-hash' });
        userId = user.id;
        const other = await users.create({ name: 'B', email: 'b@example.com', password: 'other-hash' });

        // Dois aparelhos do mesmo usuário; o segundo com outro iat.
        const now = Date.now();
        const spy = jest.spyOn(Date, 'now').mockReturnValue(now - 60_000);
        const firstDevice = createSessionToken(user.id, 'old-hash');
        spy.mockRestore();
        oldTokens = [firstDevice, createSessionToken(user.id, 'old-hash')];
        otherUserToken = createSessionToken(other.id, 'other-hash');

        await users.update(user.id, { password: 'new-hash' });
        currentToken = createSessionToken(user.id, 'new-hash');

        // Como o banco, devolve uma cópia: o que uma rota apaga do usuário não vaza para a próxima.
        const findById = users.findById.bind(users);
        users.findById = async userId => {
            const found = await findById(userId);
            return found && Object.assign(Object.create(Object.getPrototypeOf(found)), found);
        };
    });

    // Passar da autenticação não exige sucesso: os serviços não têm dependências registradas aqui.
    it.each(protectedRoutes)('%s %s should end both old sessions and keep the others', async (method, path) => {
        for (const token of oldTokens) {
            await expect(statusOf(method, path, token)).resolves.toBe(401);
        }
        await expect(statusOf(method, path, currentToken)).resolves.not.toBe(401);
        await expect(statusOf(method, path, otherUserToken)).resolves.not.toBe(401);
    });

    it.each(protectedRoutes)('%s %s should answer 403 only to a client in a route of providers', async (method, path) => {
        const onlyProviders = providerRoutes.includes(`${method} ${path}`);

        expect((await statusOf(method, path, currentToken)) === 403).toBe(onlyProviders);
        // A promoção vale para o token já emitido.
        users.setProvider(userId, true);
        await expect(statusOf(method, path, currentToken)).resolves.not.toBe(403);
        users.setProvider(userId, false);
    });
});
