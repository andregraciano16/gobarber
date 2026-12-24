// Dados do agendamento visíveis ao prestador: não incluir e-mail nem outros dados pessoais do cliente.
export default interface IProviderAppointmentDTO {
    id: string;
    date: Date;
    // "HH:mm" no fuso do negócio (APP_TIMEZONE).
    time: string;
    // Nulo enquanto o agendamento está ativo.
    canceled_at: Date | null;
    canceled_by_provider: boolean;
    // O horário cancelado pelo prestador foi liberado.
    slot_released: boolean;
    user: {
        id: string;
        name: string;
        avatar_url: string | null;
    } | null;
}
