interface IDay {
    year: number;
    month: number;
    day: number;
}

// "public" separa das agendas antigas do cache, que não expiram e contêm o e-mail dos clientes.
export default function providerAppointmentsCacheKey(providerId: string, { year, month, day }: IDay): string {
    return `provider-appointments:public:${providerId}:${year}-${month}-${day}`;
}
