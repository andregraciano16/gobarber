// Antecedência mínima para o cliente cancelar.
export const CANCELLATION_DEADLINE_HOURS = 2;

export function isCancelable(date: Date, now: number): boolean {
    return date.getTime() - now >= CANCELLATION_DEADLINE_HOURS * 60 * 60 * 1000;
}
