import { Agent, createServer, IncomingMessage, request, Server, ServerResponse } from 'http';
import { AddressInfo, connect } from 'net';

import createServerCloser from './closeServer';

describe('createServerCloser', () => {
    let server: Server;
    let agent: Agent;
    let close: () => Promise<void>;
    let handle: (response: ServerResponse) => void;

    const port = () => (server.address() as AddressInfo).port;

    const get = () => new Promise<{ body: string; connection?: string }>((resolve, reject) => {
        request({ host: '127.0.0.1', port: port(), agent }, (response: IncomingMessage) => {
            let body = '';
            response.on('data', data => { body += data; });
            response.on('end', () => resolve({ body, connection: response.headers.connection }));
        }).on('error', reject).end();
    });

    // O pedido em andamento, com a resposta nas mãos do teste.
    const getPending = async () => {
        let answer = Promise.resolve({ body: '' } as { body: string; connection?: string });
        const response = await new Promise<ServerResponse>(resolve => {
            handle = resolve;
            answer = get();
        });
        return { answer, response };
    };

    beforeEach(async () => {
        agent = new Agent({ keepAlive: true });
        handle = response => { response.end('ok'); };
        server = createServer();
        // Uma conexão ociosa só sairia sozinha depois do limite do teste.
        server.keepAliveTimeout = 60 * 1000;
        close = createServerCloser(server);
        server.on('request', (_, response) => handle(response));
        await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
    });

    afterEach(() => {
        agent.destroy();
        server.closeAllConnections();
        server.close();
    });

    it('should not be held by an idle keep-alive connection', async () => {
        await expect(get()).resolves.toEqual({ body: 'ok', connection: 'keep-alive' });

        await close();
        expect(server.listening).toBe(false);
    });

    it('should not be held by a connection that never sends a request', async () => {
        const socket = connect(port(), '127.0.0.1');
        await new Promise(resolve => { server.once('connection', resolve); });
        const closed = new Promise(resolve => { socket.once('close', resolve); });

        await close();
        await closed;
    });

    it('should wait for the request in progress, refuse new connections and end the connection', async () => {
        const { answer, response } = await getPending();
        const address = port();
        const closed = jest.fn();
        const closing = close().then(closed);

        // Mais que a espera da conexão muda, que não pode derrubar esta.
        await new Promise(resolve => { setTimeout(resolve, 1200); });
        expect(closed).not.toHaveBeenCalled();
        await expect(fetch(`http://127.0.0.1:${address}`)).rejects.toThrow();

        response.end('late');
        await expect(answer).resolves.toEqual({ body: 'late', connection: 'close' });
        await closing;
    });

    it('should finish a response that had already started', async () => {
        const { answer, response } = await getPending();
        response.write('first,');
        const closing = close();

        response.end('last');
        await expect(answer).resolves.toEqual({ body: 'first,last', connection: 'keep-alive' });
        await closing;
    });

    it('should do nothing when the server is not listening', async () => {
        await close();
        await expect(close()).resolves.toBeUndefined();
    });
});
