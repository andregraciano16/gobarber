import IProviderDTO from './IProviderDTO';

// Agendamento do cliente: do prestador, só os dados visíveis a qualquer usuário logado.
export default interface IUserAppointmentDTO {
    id: string;
    date: Date;
    // "yyyy-MM-dd" e "HH:mm" no fuso do negócio (APP_TIMEZONE).
    local_date: string;
    time: string;
    cancelable: boolean;
    // Só quando o pedido inclui os cancelados.
    canceled_by_provider?: boolean;
    provider: IProviderDTO | null;
}
