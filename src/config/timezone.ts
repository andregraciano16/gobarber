const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

function invalidTimezone(value: string): Error {
    return new Error(
        `APP_TIMEZONE must be an IANA time zone name, with the exact spelling (e.g. "${DEFAULT_TIMEZONE}"), received "${value}"`,
    );
}

export function parseTimezone(value: string | undefined): string {
    const timezone = value || DEFAULT_TIMEZONE;

    // Deslocamentos como "-03:00" ficam de fora: o Node os ignora em TZ e o Postgres inverte o sinal.
    if (!/^[A-Za-z][\w/+-]*$/.test(timezone)) {
        throw invalidTimezone(timezone);
    }

    try {
        new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    } catch {
        throw invalidTimezone(timezone);
    }

    return timezone;
}

export function applyTimezone(timezone: string): void {
    process.env.TZ = timezone;

    // Com a grafia errada (ex.: "america/sao_paulo") o Node usa UTC sem avisar. Janeiro e julho
    // cobrem os fusos que só diferem de UTC no horário de verão.
    const year = new Date().getUTCFullYear();
    const applied = [0, 6].every(month => {
        const instant = new Date(Date.UTC(year, month, 1));
        return instant.toLocaleString('en-US') === instant.toLocaleString('en-US', { timeZone: timezone });
    });

    if (!applied) {
        throw invalidTimezone(timezone);
    }
}

// Fuso único da regra de negócio. Importe logo depois do dotenv, antes de qualquer uso de Date:
// daqui em diante o processo inteiro (date-fns, Date e node-postgres) trabalha neste fuso, e o
// data-source aplica o mesmo às sessões do Postgres.
const timezone = parseTimezone(process.env.APP_TIMEZONE);
applyTimezone(timezone);

export default { timezone };
