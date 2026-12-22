// Dados do prestador visíveis a qualquer usuário logado: não incluir e-mail nem outros dados pessoais.
export default interface IProviderDTO {
    id: string;
    name: string;
    avatar_url: string | null;
}
