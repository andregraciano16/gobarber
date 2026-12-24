import AppError from '@shared/error/AppError';

// O usuário não existe ou não é barbeiro: a mesma resposta nos dois casos.
class ProviderNotFoundError extends AppError {
    constructor(statusCode = 400) {
        super('Provider not found', statusCode);
    }
}

export default ProviderNotFoundError;
