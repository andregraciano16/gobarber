import { AddressInfo, createServer } from 'net';
import nodemailer, { Transporter } from 'nodemailer';

import { ISmtpMailConfig } from '@config/parsers/mail';
import FakeMailTemplateProvider from '@shared/container/providers/MailTemplateProvider/fakes/FakeMailTemplateProvider';
import SmtpMailProvider from './SmtpMailProvider';

const config: ISmtpMailConfig = {
    driver: 'smtp',
    host: 'smtp.example.com',
    port: 587,
    user: 'login',
    pass: 'S3cr3t-pass',
    from: { name: 'Equipe GoBarber', email: 'no-reply@example.com' },
    insecureLink: false,
};

const message = {
    to: { email: 'john@example.com' },
    subject: 'Subject',
    templateData: { file: 'template.hbs', variables: { link: 'https://web.example.com/?token=t0ken' } },
};

const createProvider = (changes: Partial<ISmtpMailConfig> = {}) =>
    new SmtpMailProvider({ ...config, ...changes }, new FakeMailTemplateProvider());

describe('SmtpMailProvider', () => {
    let log: jest.SpyInstance;
    let error: jest.SpyInstance;
    const logged = () => JSON.stringify([log.mock.calls, error.mock.calls]);

    beforeEach(() => {
        log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe('with a fake transporter', () => {
        const client = { sendMail: jest.fn(), verify: jest.fn() };
        let createTransport: jest.SpyInstance;

        beforeEach(() => {
            client.sendMail.mockResolvedValue({ messageId: '<id@example.com>' });
            createTransport = jest.spyOn(nodemailer, 'createTransport')
                .mockReturnValue(client as unknown as Transporter);
        });

        it.each([
            [465, true],
            [587, false],
            [2525, false],
        ])('should always require TLS on port %p', (port, secure) => {
            createProvider({ port });

            const [options] = createTransport.mock.calls[0];
            expect(options).toMatchObject({
                host: 'smtp.example.com',
                port,
                secure,
                requireTLS: true,
                forceAuth: true,
                tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
                auth: { user: 'login', pass: 'S3cr3t-pass' },
            });
            expect(options.connectionTimeout).toBe(15000);
            expect(options.socketTimeout).toBe(60000);
        });

        it('should send every message through one transporter, from the configured sender', async () => {
            const provider = createProvider();
            await provider.sendMail(message);
            await provider.sendMail(message);

            expect(createTransport).toHaveBeenCalledTimes(1);
            expect(client.sendMail).toHaveBeenCalledTimes(2);
            expect(client.sendMail).toHaveBeenCalledWith({
                from: { name: 'Equipe GoBarber', address: 'no-reply@example.com' },
                to: { address: 'john@example.com' },
                subject: 'Subject',
                html: 'Mail content',
            });
            expect(log.mock.calls[0]).toEqual(['Message sent: %s', '<id@example.com>']);
        });

        it('should use the sender of the message when there is one', async () => {
            await createProvider().sendMail({ ...message, from: { name: 'Support', email: 'support@example.com' } });

            expect(client.sendMail).toHaveBeenCalledWith(
                expect.objectContaining({ from: { name: 'Support', address: 'support@example.com' } }),
            );
        });

        it('should warn that the link should use https, without failing', async () => {
            const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
            client.verify.mockResolvedValue(true);

            await createProvider().checkDelivery();
            expect(warn).not.toHaveBeenCalled();

            await createProvider({ insecureLink: true }).checkDelivery();
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn.mock.calls[0][0]).toContain('https');
        });

        it('should reject when the delivery fails', async () => {
            client.sendMail.mockRejectedValue(new Error('smtp down'));

            await expect(createProvider().sendMail(message)).rejects.toThrow('smtp down');
        });

        it('should log the result of the connection check and never reject', async () => {
            const provider = createProvider();

            client.verify.mockResolvedValueOnce(true);
            await provider.checkDelivery();
            expect(log.mock.calls).toEqual([['SMTP connection and login verified on %s', 'smtp.example.com']]);
            expect(error).not.toHaveBeenCalled();

            client.verify.mockRejectedValueOnce(Object.assign(
                new Error('Invalid login: 535 login S3cr3t-pass refused'),
                { code: 'EAUTH', responseCode: 535, response: '535 login S3cr3t-pass refused' },
            ));
            await expect(provider.checkDelivery()).resolves.toBeUndefined();
            expect(logged()).toContain('code=EAUTH responseCode=535');
            expect(logged()).not.toContain('S3cr3t-pass');
        });
    });

    it('should give up before the login when the server does not offer STARTTLS', async () => {
        const received: string[] = [];
        const server = createServer(socket => {
            socket.on('error', () => undefined);
            socket.write('220 test\r\n');
            socket.on('data', data => {
                received.push(data.toString());
                socket.write(data.toString().startsWith('EHLO') ? '250-test\r\n250 AUTH PLAIN LOGIN\r\n' : '502 no\r\n');
            });
        });
        await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });

        try {
            const provider = createProvider({ host: '127.0.0.1', port: (server.address() as AddressInfo).port });
            await expect(provider.sendMail(message)).rejects.toMatchObject({ code: 'ETLS' });
        } finally {
            await new Promise(resolve => { server.close(resolve); });
        }

        expect(received).toHaveLength(2);
        expect(received[0]).toMatch(/^EHLO /);
        expect(received[1]).toBe('STARTTLS\r\n');
    });

    it.each([
        ['refuses STARTTLS', '454 TLS not available\r\n', 'ETLS'],
        ['closes the connection on STARTTLS', undefined, 'ECONNECTION'],
    ])('should reject without logging in when the server %s', async (_, reply, code) => {
        const received: string[] = [];
        const server = createServer(socket => {
            socket.on('error', () => undefined);
            socket.write('220 test\r\n');
            socket.on('data', data => {
                received.push(data.toString());
                if (data.toString().startsWith('EHLO')) {
                    socket.write('250-test\r\n250-STARTTLS\r\n250 AUTH PLAIN\r\n');
                } else if (reply) {
                    socket.write(reply);
                } else {
                    socket.destroy();
                }
            });
        });
        await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });

        try {
            const provider = createProvider({ host: '127.0.0.1', port: (server.address() as AddressInfo).port });
            await expect(provider.sendMail(message)).rejects.toMatchObject({ code });
        } finally {
            await new Promise(resolve => { server.close(resolve); });
        }

        expect(received.join('')).not.toContain('AUTH');
    });
});
