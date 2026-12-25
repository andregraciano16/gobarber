const MINUTE = 60;
const HOUR = 60 * MINUTE;

export interface IAttemptLimit {
    // Quantas falhas (ou pedidos) cabem na janela.
    points: number;
    // Janela, em segundos, contada a partir da primeira tentativa.
    duration: number;
    // Bloqueio, em segundos, contado a partir da falha que atinge o limite.
    // Sem ele, o bloqueio dura até o fim da janela.
    blockDuration?: number;
}

const attemptLimits = {
    loginByEmailAndIp: { points: 5, duration: 15 * MINUTE, blockDuration: 15 * MINUTE },
    loginByEmail: { points: 50, duration: HOUR, blockDuration: 15 * MINUTE },
    // Soma as senhas erradas do login e da senha atual no perfil.
    passwordByIp: { points: 30, duration: 15 * MINUTE, blockDuration: 15 * MINUTE },
    oldPasswordByUser: { points: 5, duration: 15 * MINUTE, blockDuration: 15 * MINUTE },
    forgotByEmail: { points: 3, duration: HOUR },
    forgotByIp: { points: 10, duration: HOUR },
    signupByIp: { points: 20, duration: HOUR },
    emailChangeByIp: { points: 20, duration: HOUR },
    bookingByUser: { points: 20, duration: HOUR },
    // Limite global de pedidos (RATE_LIMIT_ENABLED).
    requestByIp: { points: 600, duration: MINUTE },
};

export type AttemptRule = keyof typeof attemptLimits;

export default attemptLimits as Record<AttemptRule, IAttemptLimit>;
