import dns, { LookupAddress, LookupAllOptions } from 'dns';
import { createConnection, LookupFunction } from 'net';
import { connect as connectTls } from 'tls';
import { AbstractConnector, RedisOptions } from 'ioredis';

const searches = new Map<string, Promise<LookupAddress[]>>();

function search(hostname: string, options: LookupAllOptions): Promise<LookupAddress[]> {
    const key = `${hostname} ${options.family}`;
    const pending = searches.get(key);
    if (pending) {
        return pending;
    }

    const started = new Promise<LookupAddress[]>((resolve, reject) => {
        dns.lookup(hostname, options, (err, addresses) => (err ? reject(err) : resolve(addresses)));
    }).finally(() => searches.delete(key));
    searches.set(key, started);
    return started;
}

const sharedLookup: LookupFunction = (hostname, options, callback) => {
    search(hostname, { ...options, all: true }).then(
        addresses => (options.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family)),
        err => callback(err, ''),
    );
};

// O Node faz só duas buscas de nome por vez, e o connectTimeout do ioredis não cancela a busca. Com o nome do Redis
// sem resposta, cada reconexão somava uma à fila e a do Postgres não saía. Aqui, reconexões e clientes dividem uma só.
export default class SharedLookupConnector extends AbstractConnector {

    private options: RedisOptions;

    // O tipo do ioredis é unknown, mas ele passa as opções do cliente.
    constructor(options: unknown) {
        super((options as RedisOptions).disconnectTimeout as number);
        this.options = options as RedisOptions;
    }

    public async connect() {
        const { host, port, family, tls } = this.options;
        const options = { host, port: port as number, family, lookup: sharedLookup };

        this.connecting = true;
        this.stream = tls ? connectTls({ ...options, ...tls }) : createConnection(options);
        this.stream.once('error', err => {
            this.firstError = err;
        });
        return this.stream;
    }
}
