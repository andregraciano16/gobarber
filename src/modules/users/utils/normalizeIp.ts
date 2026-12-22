import { isIP, isIPv6 } from 'net';

// Identifica a origem da requisição: IPv4-mapeado (::ffff:a.b.c.d) vira IPv4, e IPv6 é
// agrupado por /64, já que um único cliente costuma controlar o bloco inteiro. Alguns proxies
// enviam a porta junto; ela é descartada, senão cada conexão pareceria um cliente novo.
export default function normalizeIp(ip: string | undefined): string {
    const [address] = (ip || '')
        .replace(/^\[(.*)\](:\d+)?$/, '$1')
        .replace(/^((?:::ffff:)?\d+\.\d+\.\d+\.\d+):\d+$/i, '$1')
        .split('%');

    if (!isIP(address)) {
        return 'unknown';
    }

    if (!isIPv6(address)) {
        return address;
    }

    // A classe URL devolve o IPv6 na forma canônica, só com grupos hexadecimais.
    const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
    const [head, tail] = canonical.split('::').map(part => (part ? part.split(':') : []));
    const groups = tail
        ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail]
        : head;

    if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
        return groups
            .slice(6)
            .map(group => parseInt(group, 16))
            .flatMap(value => [value >> 8, value & 255])
            .join('.');
    }

    return `${groups.slice(0, 4).join(':')}::/64`;
}
