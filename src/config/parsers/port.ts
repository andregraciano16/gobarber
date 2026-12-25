export function parsePort(name: string, value: string | undefined, defaultPort: number): number {
    const port = value || String(defaultPort);

    if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        throw new Error(`${name} must be an integer from 1 to 65535`);
    }

    return Number(port);
}

export function parseHttpPort(value: string | undefined): number {
    return parsePort('PORT', value, 3333);
}
