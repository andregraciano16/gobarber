import Appointment from '../infra/typeorm/entities/Appointment';

// O que sobra para fazer depois de excluir a conta.
export default interface IDeletedUserDTO {
    // Arquivo a apagar do disco.
    avatar: string | null;
    // Os cancelados pela exclusão, em ordem de data.
    canceled: Pick<Appointment, 'userId' | 'providerId' | 'date'>[];
}
