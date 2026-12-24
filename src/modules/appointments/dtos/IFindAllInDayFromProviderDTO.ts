export default interface IFindAllInDayFromProviderDTO {
    providerId: string;
    month: number;
    year: number;
    day: number;
    // Só para a agenda: os cancelados não ocupam o horário.
    includeCanceled?: boolean;
}
