import { Joi } from 'celebrate';

// Só a grafia com hifens: o Joi aceita outras que o Postgres recusa. Em minúsculas, como o banco devolve:
// o id também é comparado no código e faz parte das chaves do cache.
export default Joi.string().uuid({ separator: '-' }).length(36).lowercase().required();
