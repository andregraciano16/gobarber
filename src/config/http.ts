import { ServerOptions } from 'http';

import { parseHost } from './parsers/host';
import { parseHttpPort } from './parsers/port';

const SECOND = 1000;

const server: ServerOptions = {
    // Mais que o tempo ocioso dos proxies: se a API fechasse antes, um pedido enviado na mesma hora falharia.
    keepAliveTimeout: 120 * SECOND,
    // Contra quem envia aos poucos para prender conexões. Conta desde o começo do pedido, então não afeta a conexão
    // ociosa, mesmo sendo menor que o keepAliveTimeout.
    headersTimeout: 15 * SECOND,
    // O dobro dos 60 s que o app espera para enviar uma foto; o web não tem limite próprio.
    requestTimeout: 120 * SECOND,
    // De quanto em quanto tempo o Node confere os dois limites acima (padrão: 30 s).
    connectionsCheckingInterval: 5 * SECOND,
};

export default {
    host: parseHost(process.env.HOST),
    port: parseHttpPort(process.env.PORT),
    server,
};
