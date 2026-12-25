import '@config/timezone';

import { createServer } from 'http';
import { container } from 'tsyringe';

import httpConfig from '@config/http';
import IMailProvider from '@shared/container/providers/MailProvider/models/IMailProvider';
import describeError from '@shared/error/describeError';
import { waitForBackgroundTasks } from '@shared/utils/backgroundTasks';
import { closeRedisClients } from '../redis';
import initializeDataSource, { closeDataSource } from '../typeorm';
import createApp from './app';
import createServerCloser from './closeServer';
import { onShutdown, shutdown } from './shutdown';

function describeServerError(err: NodeJS.ErrnoException, port: number): string {
    switch (err.code) {
        case 'EADDRINUSE':
            return `Port ${port} is already in use: stop the other process or set PORT to a free port`;
        case 'EACCES':
            return `No permission to listen on port ${port}: set PORT to another port`;
        case 'EADDRNOTAVAIL':
            return 'HOST is not an address of this machine';
        default:
            return describeError(err);
    }
}

export default async function start(): Promise<void> {
    // O estado do processo não é mais confiável: termina o que dá e deixa a plataforma subir outro.
    for (const event of ['uncaughtException', 'unhandledRejection']) {
        process.on(event, err => {
            console.error(`${event}, shutting down:`, describeError(err));
            shutdown(1);
        });
    }

    const { host, port } = httpConfig;
    const server = createServer(httpConfig.server);
    const closeServer = createServerCloser(server);
    server.on('request', createApp());

    // Nesta ordem: os pedidos ainda podem criar tarefas, e os dois usam o banco e o Redis.
    onShutdown(async () => {
        await closeServer();
        await waitForBackgroundTasks();
        await closeDataSource();
        closeRedisClients();
    });

    try {
        await initializeDataSource();
    } catch (err) {
        console.error('Failed to initialize the database connection', describeError(err));
        return shutdown(1);
    }

    server.on('error', err => {
        console.error(describeServerError(err, port));
        shutdown(1);
    });

    server.listen({ host, port }, () => {
        console.log(` Server started on port ${port}!`);
        // Em segundo plano: a API já está atendendo. É só um teste, que o encerramento não espera.
        container.resolve<IMailProvider>('MailProvider').checkDelivery();
    });
}
