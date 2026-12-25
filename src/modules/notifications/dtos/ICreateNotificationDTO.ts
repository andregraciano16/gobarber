export default interface ICreateNotificationDTO {
    content: string;
    recipient_id: string;
    // De quem é o nome no texto; nulo se não traz nenhum.
    author_id: string | null;
}