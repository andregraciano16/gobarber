import AppError from '@shared/error/AppError';

// Os clientes encerram a sessão com esta resposta.
class InvalidSessionError extends AppError {
    constructor() {
        super('Invalid JWT token', 401);
    }
}

export default InvalidSessionError;
