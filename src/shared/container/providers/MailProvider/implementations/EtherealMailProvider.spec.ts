import 'reflect-metadata';
import nodemailer, { TestAccount, Transporter } from 'nodemailer';

import FakeMailTemplateProvider from '@shared/container/providers/MailTemplateProvider/fakes/FakeMailTemplateProvider';
import EtherealMailProvider from './EtherealMailProvider';

const message = {
    to: { email: 'john@example.com' },
    subject: 'Subject',
    templateData: { file: 'template.hbs', variables: {} },
};

describe('EtherealMailProvider', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('should use the name and the email of the sender, or the defaults', async () => {
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        const sendMail = jest.fn().mockResolvedValue({ messageId: '<id@example.com>' });
        jest.spyOn(nodemailer, 'createTestAccount').mockResolvedValue({ smtp: {} } as TestAccount);
        jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail } as unknown as Transporter);
        const provider = new EtherealMailProvider(new FakeMailTemplateProvider());

        await provider.sendMail({ ...message, from: { name: 'Support', email: 'support@example.com' } });
        await provider.sendMail(message);

        expect(sendMail.mock.calls.map(([{ from }]) => from)).toEqual([
            { name: 'Support', address: 'support@example.com' },
            { name: 'Equipe GoBarber', address: 'equipe@gobarber.com.br' },
        ]);
    });

    it('should warn that nothing will be delivered, without creating an account', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const createTestAccount = jest.spyOn(nodemailer, 'createTestAccount');

        await new EtherealMailProvider(new FakeMailTemplateProvider()).checkDelivery();

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain('NO EMAIL WILL BE DELIVERED');
        expect(createTestAccount).not.toHaveBeenCalled();
    });

    it('should try to create the account again after a failure', async () => {
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        const sendMail = jest.fn().mockResolvedValue({ messageId: '<id@example.com>' });
        const createTestAccount = jest.spyOn(nodemailer, 'createTestAccount')
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue({ smtp: {} } as TestAccount);
        jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail } as unknown as Transporter);
        const provider = new EtherealMailProvider(new FakeMailTemplateProvider());

        await expect(provider.sendMail(message)).rejects.toThrow('offline');
        await provider.sendMail(message);

        expect(createTestAccount).toHaveBeenCalledTimes(2);
        expect(sendMail).toHaveBeenCalledTimes(1);
    });
});
