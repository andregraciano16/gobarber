import { applyTimezone, parseTimezone } from './parsers/timezone';

// Fuso único da regra de negócio. Importe logo depois do dotenv, antes de qualquer uso de Date:
// daqui em diante o processo inteiro (date-fns, Date e node-postgres) trabalha neste fuso, e o
// data-source aplica o mesmo às sessões do Postgres.
const timezone = parseTimezone(process.env.APP_TIMEZONE);
applyTimezone(timezone);

export default { timezone };
