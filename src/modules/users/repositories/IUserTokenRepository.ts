import UserToken from '../infra/typeorm/entities/UserToken';

export default interface IUserTokensRepository {
    // Devolve undefined, sem gravar, se o usuário excluiu a conta.
    generate(userId: string): Promise<UserToken | undefined>;
    findByToken(token: string): Promise<UserToken | undefined>;
    delete(id: string): Promise<void>;
    deleteAllByUserId(userId: string): Promise<void>;
    // Apaga todos os links do usuário e diz se este ainda existia: entre pedidos simultâneos, só um recebe true.
    consume(userToken: UserToken): Promise<boolean>;
}
