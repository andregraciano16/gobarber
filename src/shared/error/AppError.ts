class AppError {
    public readonly message: string;

    public readonly statusCode: number;

    // Segundos até poder tentar de novo (só nos bloqueios por excesso de tentativas).
    public readonly retryAfter?: number;

    constructor(message: string, statusCode = 400, retryAfter?: number) {
        this.message = message;
        this.statusCode = statusCode;
        this.retryAfter = retryAfter;
    }
}

export default AppError;
