import { Joi } from 'celebrate';

import { parseDay } from '../../../utils/day';

const monthFields = {
    year: Joi.number().integer().min(1970).max(9999).required(),
    month: Joi.number().integer().min(1).max(12).required(),
};

// Parâmetros extras continuam ignorados.
export const monthQuery = Joi.object(monthFields).unknown();

export const dayQuery = Joi.object({
    ...monthFields,
    // Depois do ano e do mês, que aqui já estão validados e convertidos.
    day: Joi.number().integer().min(1).required().custom((day, helpers) => {
        const { year, month } = helpers.state.ancestors[0];
        const limit = new Date(year, month, 0).getDate();
        return day > limit ? helpers.error('number.max', { limit }) : day;
    }),
}).unknown();

// "yyyy-MM-dd", com os mesmos limites das consultas.
export const dayText = Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .custom((text, helpers) => (dayQuery.validate(parseDay(text)).error ? helpers.error('any.invalid') : text))
    .required();
