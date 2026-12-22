import { AttemptRule } from '@config/attemptLimits';

export interface IAttempt {
    rule: AttemptRule;
    key: string;
}

export default interface IAttemptLimiterProvider {

    // Reserva uma vaga em todas as regras antes de conferir a senha. Se uma delas estiver
    // no limite, não soma em nenhuma e lança TooManyAttemptsError.
    reserve(attempts: IAttempt[]): Promise<void>;
    // Transforma a reserva em falha; a falha que atinge o limite inicia o bloqueio.
    fail(attempts: IAttempt[]): Promise<void>;
    // Devolve a reserva sem contar falha.
    release(attempts: IAttempt[]): Promise<void>;
    // Zera a contagem e o bloqueio.
    clear(attempts: IAttempt[]): Promise<void>;
    // Conta um pedido na hora, sem reserva. Lança TooManyAttemptsError acima do limite.
    hit(attempt: IAttempt): Promise<void>;

}
