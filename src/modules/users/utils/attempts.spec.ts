import { forgotByEmail, loginByEmail, loginByEmailAndIp } from './attempts';
import normalizeIp from './normalizeIp';

describe('attempts', () => {
    it.each([
        ['203.0.113.1', '203.0.113.1'],
        ['::ffff:203.0.113.1', '203.0.113.1'],
        ['::FFFF:cb00:7101', '203.0.113.1'],
        ['2001:DB8:0001:2:3:4:5:6', '2001:db8:1:2::/64'],
        ['2001:db8:1:2::1', '2001:db8:1:2::/64'],
        ['2001:db8::1', '2001:db8:0:0::/64'],
        ['fe80::1%eth0', 'fe80:0:0:0::/64'],
        ['::1', '0:0:0:0::/64'],
        ['::', '0:0:0:0::/64'],
        ['203.0.113.1:5555', '203.0.113.1'],
        ['::ffff:203.0.113.1:5555', '203.0.113.1'],
        ['[2001:db8:1:2::1]:443', '2001:db8:1:2::/64'],
        ['[2001:db8:1:2::1]', '2001:db8:1:2::/64'],
        ['[::ffff:203.0.113.1]:443', '203.0.113.1'],
        [undefined, 'unknown'],
        ['', 'unknown'],
        ['203.0.113.999', 'unknown'],
        ['203.0.113.1:port', 'unknown'],
        ['[2001:db8::1', 'unknown'],
        ['garbage', 'unknown'],
    ])('should group the IP %p as %p', (ip, expected) => {
        expect(normalizeIp(ip)).toBe(expected);
    });

    it('should not expose the email and should ignore its case', () => {
        const attempts = (email: string) => [
            loginByEmail(email),
            loginByEmailAndIp(email, '203.0.113.1', 'hash'),
            forgotByEmail(email),
        ];

        expect(attempts('JohnDoe@Exemple.com')).toEqual(attempts('johndoe@exemple.com'));
        expect(attempts('other@exemple.com')).not.toEqual(attempts('johndoe@exemple.com'));
        attempts('johndoe@exemple.com').forEach(({ key }) => {
            expect(key).toMatch(/^[0-9a-f]{64}(:203\.0\.113\.1)?$/);
        });
    });

    it('should change the login key of the IP, without exposing the hash, when the password changes', () => {
        const before = loginByEmailAndIp('johndoe@exemple.com', '203.0.113.1', 'old-hash');
        const after = loginByEmailAndIp('johndoe@exemple.com', '203.0.113.1', 'new-hash');

        expect(before.key).not.toBe(after.key);
        expect(before.key).not.toContain('old-hash');
    });
});
