import { createServer, Server } from 'http';
import { AddressInfo, connect } from 'net';

import httpConfig from './http';

// Os tempos da API divididos por 100, com o Node de verdade.
const SCALE = 100;
const wait = (time: number) => new Promise(resolve => { setTimeout(resolve, time); });

describe('http', () => {
    const { keepAliveTimeout, headersTimeout, requestTimeout, connectionsCheckingInterval } = httpConfig.server;
    const idle = Number(keepAliveTimeout) / SCALE;
    const headers = Number(headersTimeout) / SCALE;
    let server: Server;
    let port: number;

    beforeEach(async () => {
        server = createServer({
            keepAliveTimeout: idle,
            headersTimeout: headers,
            requestTimeout: Number(requestTimeout) / SCALE,
            connectionsCheckingInterval: Number(connectionsCheckingInterval) / SCALE,
        }, (request, response) => { response.end('ok'); });
        await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
        port = (server.address() as AddressInfo).port;
    });

    afterEach(async () => {
        server.closeAllConnections();
        await new Promise(resolve => { server.close(resolve); });
    });

    // Direto no socket: o cliente HTTP do Node descartaria a conexão sozinho com um tempo tão curto.
    const open = () => {
        const socket = connect(port, '127.0.0.1');
        const connection = { socket, answer: '', closed: new Promise(resolve => { socket.once('close', resolve); }) };
        socket.on('data', data => { connection.answer += data; });
        return connection;
    };

    it('should keep an idle connection longer than the time to send the headers', async () => {
        const connection = open();
        const send = async () => {
            connection.answer = '';
            connection.socket.write('GET / HTTP/1.1\r\nHost: x\r\n\r\n');
            await new Promise(resolve => { connection.socket.once('data', resolve); });
            return connection.answer.split('\r\n')[0];
        };

        await expect(send()).resolves.toBe('HTTP/1.1 200 OK');
        await wait(headers * 4);
        await expect(send()).resolves.toBe('HTTP/1.1 200 OK');
        connection.socket.destroy();
    });

    it('should drop who does not finish the headers in time', async () => {
        const start = Date.now();
        const connection = open();
        connection.socket.write('GET / HTTP/1.1\r\nHost: x\r\n');
        await connection.closed;

        expect(connection.answer).toContain('408 Request Timeout');
        expect(Date.now() - start).toBeLessThan(idle);
    });
});
