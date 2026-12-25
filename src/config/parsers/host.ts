import { isIP } from 'net';

// Só IP: "localhost" abriria a porta apenas em IPv4 ou apenas em IPv6, conforme a máquina.
export function parseHost(value: string | undefined): string | undefined {
    if (value && !isIP(value)) {
        throw new Error('HOST must be an IP address, such as 127.0.0.1 (empty = every interface)');
    }

    return value || undefined;
}
