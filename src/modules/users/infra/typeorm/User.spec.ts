import 'reflect-metadata';

import User from './entities/User';

describe('User avatarUrl', () => {
    const env = process.env;

    afterEach(() => {
        process.env = env;
    });

    it('should build the address of the photo, whether APP_API_URL ends with a slash or not', () => {
        const user = Object.assign(new User(), { avatar: 'photo.png' });

        for (const url of ['https://api.example.com', 'https://api.example.com/', 'https://api.example.com//']) {
            process.env = { ...env, APP_API_URL: url };
            expect(user.avatarUrl).toBe('https://api.example.com/files/photo.png');
        }
    });

    it('should have no address without a photo', () => {
        expect(new User().avatarUrl).toBeNull();
    });
});
