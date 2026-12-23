import ISendMailDTO from '../dtos/ISendMailDTO';

export default interface IMailProvider {

    sendMail(data: ISendMailDTO): Promise<void>;

    // Chamado ao subir a API: registra no log se os e-mails serão entregues. Nunca rejeita.
    checkDelivery(): Promise<void>;

}
