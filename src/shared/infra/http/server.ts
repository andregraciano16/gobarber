import 'reflect-metadata';
import 'dotenv/config';

import findEnvironmentErrors, { findEnvironmentWarnings } from '@config/environment';
import prepareUploadFolders from '@config/uploadFolders';
import { handleSignals } from './shutdown';

const errors = findEnvironmentErrors(process.env);

if (errors.length > 0) {
    console.error(
        ['The API did not start. Fix the environment variables (see .env.example):', ...errors].join('\n- '),
    );
    process.exit(1);
}

findEnvironmentWarnings(process.env).forEach(warning => console.warn(warning));

// Antes de carregar o resto: o multer cria o tmp ao ser importado e, sem permissão, falharia sem explicar.
try {
    prepareUploadFolders();
} catch (err) {
    console.error(`The API did not start. ${(err as Error).message}`);
    process.exit(1);
}

// Antes de carregar o resto, o que demora: sem isto, como processo 1 de um contêiner, a API ignoraria o sinal.
handleSignals();

// Importa aqui dentro: os módulos leem as variáveis ao carregar.
import('./start').then(({ default: start }) => start());
