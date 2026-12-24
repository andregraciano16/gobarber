import timezoneConfig from '@config/timezone';
import { ListKey } from '@shared/container/providers/CacheProvider/models/ICacheProvider';

interface IDay {
    year: number;
    month: number;
    day: number;
}

// "v4" separa das agendas de versões antigas, que não dizem se o horário foi liberado (as mais velhas não expiravam
// e contêm o e-mail dos clientes), e o fuso separa das gravadas com outro APP_TIMEZONE, em que o dia e a hora eram outros.
export default function providerAppointmentsCacheKey(providerId: string, { year, month, day }: IDay): ListKey {
    return `provider-appointments:v4:${timezoneConfig.timezone}:${providerId}:${year}-${month}-${day}`;
}
