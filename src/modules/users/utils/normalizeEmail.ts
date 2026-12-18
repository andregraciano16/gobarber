// Regra única de comparação e gravação de e-mails: maiúsculas e minúsculas não se diferenciam.
export default function normalizeEmail(email: string): string {
    return email.toLowerCase();
}
