import { BlockList, isIP } from 'net';

const localNetworks = new BlockList();
localNetworks.addSubnet('127.0.0.0', 8);
localNetworks.addSubnet('10.0.0.0', 8);
localNetworks.addSubnet('172.16.0.0', 12);
localNetworks.addSubnet('192.168.0.0', 16);
localNetworks.addAddress('::1', 'ipv6');
localNetworks.addSubnet('fc00::', 7, 'ipv6');

export function isLocalHost(hostname: string): boolean {
    const host = hostname.replace(/^\[|\]$/g, '');
    const version = isIP(host);
    return host === 'localhost' || (version > 0 && localNetworks.check(host, version === 6 ? 'ipv6' : 'ipv4'));
}

// Em http para fora da rede local, quem estiver no caminho lê o que passa.
export function isInsecureUrl(value: string): boolean {
    const { protocol, hostname } = new URL(value);
    return protocol === 'http:' && !isLocalHost(hostname);
}

// Dentro da rede do servidor: também um nome sem domínio, como o de um contêiner, e os sufixos que não existem na internet.
export function isPrivateHost(hostname: string): boolean {
    return isLocalHost(hostname) || (!isIP(hostname) && (!hostname.includes('.') || /\.(internal|local|localhost)$/i.test(hostname)));
}

export function findUrlError(name: string, value: string, env: NodeJS.ProcessEnv): string | undefined {
    // O new URL aceitaria "https:exemplo" e espaços, mas os links usam o valor como foi escrito.
    if (!/^https?:\/\/\S+$/i.test(value) || !URL.canParse(value)) {
        return `${name} must be a valid http or https URL`;
    }

    if (env.NODE_ENV !== 'production') {
        return undefined;
    }

    // O caminho dos links é escrito depois do valor, e as credenciais iriam junto para quem os recebe.
    const { username, password } = new URL(value);
    if (username || password || /[?#]/.test(value)) {
        return `${name} must not have credentials, "?" or "#"`;
    }

    return isInsecureUrl(value)
        ? `${name} must use https when NODE_ENV is production (http only for a local network host)`
        : undefined;
}
