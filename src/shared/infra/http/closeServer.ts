import { Server, ServerResponse } from 'http';
import { Socket } from 'net';

const SILENT_CONNECTION_MS = 1000;

/** Chame antes de registrar a aplicação no servidor. A função devolvida para de aceitar e espera os pedidos em andamento. */
export default function createServerCloser(server: Server): () => Promise<void> {
    const sockets = new Set<Socket>();
    const responses = new Set<ServerResponse>();
    let closing = false;

    server.on('connection', socket => {
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
    });

    server.on('request', (request, response) => {
        responses.add(response);
        if (closing) {
            response.setHeader('Connection', 'close');
        }
        response.once('close', () => {
            responses.delete(response);
            // A que já tinha enviado os cabeçalhos ao encerrar deixaria a conexão aberta.
            if (closing) {
                server.closeIdleConnections();
            }
        });
    });

    return async () => {
        if (!server.listening) {
            return;
        }

        closing = true;
        responses.forEach(response => {
            if (!response.headersSent) {
                response.setHeader('Connection', 'close');
            }
        });

        // O close fecha as ociosas, mas não a que abriu e ainda não mandou um pedido completo: ela pode estar para mandar,
        // então espera um pouco.
        const timer = setTimeout(() => {
            const busy = new Set([...responses].map(response => response.socket));
            sockets.forEach(socket => busy.has(socket) || socket.destroy());
        }, SILENT_CONNECTION_MS);

        await new Promise(resolve => { server.close(resolve); });
        clearTimeout(timer);
    };
}
