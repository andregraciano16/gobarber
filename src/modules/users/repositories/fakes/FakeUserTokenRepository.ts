import { randomUUID } from 'crypto';
import IUserTokenRepository from '@modules/users/repositories/IUserTokenRepository';
import UserToken from '@modules/users/infra/typeorm/entities/UserToken';


class FakeUserTokenRepository implements IUserTokenRepository {

    private userTokens: UserToken[] = [];

    public async generate(userId: string): Promise<UserToken> {
        const userToken = new UserToken();

        Object.assign(userToken, {
            id: randomUUID(),
            token: randomUUID(),
            userId,
            createdAt: new Date(),
            updatedAt: new Date(),
        });
        this.userTokens.push(userToken);
        return userToken;
    }

    public async findByToken(token: string): Promise<UserToken | undefined> {
        const userToken = this.userTokens.find(findToken => findToken.token === token);
        return userToken;
    }

    public async deleteAllByUserId(userId: string): Promise<void> {
        this.userTokens = this.userTokens.filter(userToken => userToken.userId !== userId);
    }

    public async consume({ id, userId }: UserToken): Promise<boolean> {
        const existed = this.userTokens.some(userToken => userToken.id === id);
        await this.deleteAllByUserId(userId);
        return existed;
    }

    public async delete(id: string): Promise<void> {
        this.userTokens = this.userTokens.filter(userToken => userToken.id !== id);
    }

}

export default FakeUserTokenRepository;
