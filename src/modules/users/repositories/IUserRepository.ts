import User from '../infra/typeorm/entities/User';
import ICreateUserDTO from '../dtos/ICreateUserDTO';
import IUpdateUserDTO from '../dtos/IUpdateUserDTO';
import IFindAllProvidersDTO from '../dtos/IFindAllProvidersDTO';

// As implementações normalizam o e-mail (normalizeEmail) na busca e na gravação, e create/update lançam
// EmailAlreadyInUseError quando ele já pertence a outro usuário.
// A conta excluída não existe para nenhum destes métodos: não é encontrada nem alterada, e o e-mail dela fica livre.
export default interface IUsersRepositories {

    // Só os barbeiros.
    findAllProviders(data?: IFindAllProvidersDTO): Promise<User[]>;
    findById(id: string): Promise<User | undefined>;
    findByEmail(email: string): Promise<User | undefined>;
    create(data: ICreateUserDTO): Promise<User>;
    // Grava só os campos informados: regravar o usuário inteiro desfaria uma troca de senha simultânea.
    // Com currentPassword, só grava se o hash no banco ainda for esse. Devolve o usuário atualizado, ou
    // undefined quando nada foi gravado.
    update(id: string, changes: IUpdateUserDTO, currentPassword?: string): Promise<User | undefined>;
    // Devolve também a foto anterior, para apagar o arquivo: lida antes e à parte, dois envios simultâneos deixariam um
    // arquivo sobrando. Undefined quando o usuário não existe.
    updateAvatar(id: string, avatar: string): Promise<{ user: User; previousAvatar: string | null } | undefined>;
    // Falso quando o usuário não existe.
    // Para remover ou excluir a conta, que dependem dos agendamentos, veja IAppointmentsRepository.
    promoteToProvider(id: string): Promise<boolean>;

}
