import { Repository } from 'typeorm';
import AppDataSource from '@shared/infra/typeorm/data-source';
import IUserTokenRepository from '@modules/users/repositories/IUserTokenRepository';
import UserToken from '../entities/UserToken';

class UsersTokenRepository implements IUserTokenRepository {
    private ormRepository: Repository<UserToken>;

    constructor() {
        this.ormRepository = AppDataSource.getRepository(UserToken);
    }

    public async findByToken(token: string): Promise<UserToken | undefined> {
        const userToken = await this.ormRepository.findOne({
            where: { token }
        });
        return userToken ?? undefined;
    }

    public async generate(userId: string): Promise<UserToken> {
        const userToken = this.ormRepository.create({
            userId
        });
        await this.ormRepository.save(userToken);

        return userToken;
    }

    public async deleteAllByUserId(userId: string): Promise<void> {
        await this.ormRepository.delete({ userId });
    }

    public async consume({ id, userId }: UserToken): Promise<boolean> {
        const { raw } = await this.ormRepository
            .createQueryBuilder()
            .delete()
            .where({ userId })
            .returning('id')
            .execute();
        return (raw as { id: string }[]).some(deleted => deleted.id === id);
    }

    public async delete(id: string): Promise<void> {
        await this.ormRepository.delete(id);
    }

}

export default UsersTokenRepository;
