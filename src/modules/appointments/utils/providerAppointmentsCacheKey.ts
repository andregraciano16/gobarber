import timezoneConfig from '@config/timezone';

interface IDay {
    year: number;
    month: number;
    day: number;
}

// As agendas não expiram: "v2" separa das antigas, que não têm `time` (as mais velhas contêm o e-mail
// dos clientes), e o fuso separa das gravadas com outro APP_TIMEZONE, em que o dia e a hora eram outros.
export default function providerAppointmentsCacheKey(providerId: string, { year, month, day }: IDay): string {
    return `provider-appointments:v2:${timezoneConfig.timezone}:${providerId}:${year}-${month}-${day}`;
}
