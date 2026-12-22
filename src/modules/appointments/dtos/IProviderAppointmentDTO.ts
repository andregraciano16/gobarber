// Dados do agendamento visíveis ao prestador: não incluir e-mail nem outros dados pessoais do cliente.
export default interface IProviderAppointmentDTO {
    id: string;
    date: Date;
    user: {
        id: string;
        name: string;
        avatar_url: string | null;
    } | null;
}
