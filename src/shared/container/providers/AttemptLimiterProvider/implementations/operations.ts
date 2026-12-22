// Códigos passados como "points" para o rate-limiter-flexible. Reserva e devolução são os
// valores que consume() e reward() já usam por padrão.
export const RESERVE = 1;
export const RELEASE = 1;
export const HIT = 2;
export const FAIL = 0;

// Espera sugerida quando o limite está tomado só por tentativas ainda em andamento.
export const PENDING_RETRY_MS = 1000;
