import { EntityManager, EntityTarget, FindOptionsOrder, FindOptionsWhere, In } from 'typeorm';

import User from '@modules/users/infra/typeorm/entities/User';

// Ordem dos locks, para não haver deadlock: o do dia do prestador, users, user_tokens, closed_days, notifications e
// appointments. Dentro das duas últimas, por id: o UPDATE e o DELETE de várias linhas não têm ordem definida, então as travam
// antes por aqui. Nas de user_tokens e closed_days, só da própria conta, quem trava é a linha dela em users.
export function lockInOrder<T extends { id: string }>(
    manager: EntityManager,
    entity: EntityTarget<T>,
    where: FindOptionsWhere<T> | FindOptionsWhere<T>[],
): Promise<T[]> {
    return manager.find(entity, {
        where,
        order: { id: 'ASC' } as FindOptionsOrder<T>,
        lock: { mode: 'pessimistic_write' },
    });
}

// FOR SHARE: até o fim da transação, as contas devolvidas não são excluídas nem deixam de ser de barbeiro. A chave
// estrangeira não basta: a linha da conta excluída continua existindo.
export function lockActiveUsers(manager: EntityManager, ids: string[]): Promise<User[]> {
    return manager.find(User, {
        select: { id: true, isProvider: true },
        where: { id: In(ids) },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_read' },
    });
}
