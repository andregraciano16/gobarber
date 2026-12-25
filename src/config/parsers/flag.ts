// Um valor como "yes" ou "1" é recusado: lido como desligado, deixaria a conexão sem TLS sem avisar.
export function parseFlag(name: string, value: string | undefined): boolean {
    if (value && value !== 'true' && value !== 'false') {
        throw new Error(`${name} must be "true" or "false"`);
    }

    return value === 'true';
}
