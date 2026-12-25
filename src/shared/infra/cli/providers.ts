import 'reflect-metadata';
import 'dotenv/config';

// Do banco, só o código: a mensagem pode trazer os dados consultados.
function explain(err: unknown): string {
    const { name, message, code } = Object(err);

    if (code === '42703') {
        return 'falta no banco uma coluna que esta versão usa. Rode as migrations antes.';
    }

    return name === 'QueryFailedError' ? `erro ${code} no banco.` : message || code;
}

// Importa aqui dentro: sem as variáveis do banco, a falha já acontece ao carregar.
import('./manageProviders')
    .then(({ default: manageProviders }) => manageProviders(process.argv.slice(2)))
    .then(done => {
        // Sem process.exit, que poderia cortar a saída.
        process.exitCode = done ? 0 : 1;
    })
    .catch(err => {
        console.error(`Não foi possível concluir: ${explain(err)}`);
        process.exitCode = 1;
    });
