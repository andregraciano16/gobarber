import timezoneConfig from '@config/timezone';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import providerAppointmentsCacheKey from './providerAppointmentsCacheKey';

const day = { year: 2020, month: 5, day: 20 };

describe('providerAppointmentsCacheKey', () => {
    afterEach(() => {
        timezoneConfig.timezone = 'America/Sao_Paulo';
    });

    it('should identify the time zone, the provider and the day', () => {
        expect(providerAppointmentsCacheKey('provider', day)).toBe(
            'provider-appointments:v4:America/Sao_Paulo:provider:2020-5-20',
        );
    });

    it('should not share lists between time zones', () => {
        const key = providerAppointmentsCacheKey('provider', day);
        timezoneConfig.timezone = 'Asia/Tokyo';

        expect(providerAppointmentsCacheKey('provider', day)).not.toBe(key);
    });

    it('should still be cleared by the prefix', async () => {
        const cache = new FakeCacheProvider();
        const key = providerAppointmentsCacheKey('provider', day);
        await cache.save(key, []);
        await cache.invalidatePrefix('provider-appointments');

        expect(await cache.recover(key)).toBeNull();
    });
});
