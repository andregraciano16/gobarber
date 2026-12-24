import AppError from '@shared/error/AppError';
import { clearCachedLists } from '@shared/container/providers/CacheProvider/implementations/RedisCacheProvider';
import AppDataSource from '@shared/infra/typeorm/data-source';
import initializeDataSource from '@shared/infra/typeorm';
import AppointmentsRepository from '@modules/appointments/infra/typeorm/repositories/AppointmentsRepository';
import PromoteProviderService from '@modules/appointments/services/PromoteProviderService';
import RemoveProviderService from '@modules/appointments/services/RemoveProviderService';
import { cleanName } from '@modules/appointments/utils/notifyAppointment';
import User from '@modules/users/infra/typeorm/entities/User';
import UserRepository from '@modules/users/infra/typeorm/repositories/UserRepository';

const USAGE = `Uso:
  yarn provider:promote <e-mail>   torna barbeiro
  yarn provider:remove <e-mail>    deixa de ser barbeiro
  yarn provider:list               lista os barbeiros
No build: node dist/shared/infra/cli/providers.js promote|remove|list [e-mail]`;

// O e-mail identifica a pessoa: letras de outro alfabeto, inversões e invisíveis o fariam parecer o de outra. A barra
// também é escapada, para ninguém imitar um escape.
const showEmail = (email: string) =>
    email.replace(/[^!-~]|\\/gu, character => `\\u{${character.codePointAt(0)?.toString(16)}}`);

function warnUnusual(...emails: string[]): void {
    if (emails.some(email => showEmail(email) !== email)) {
        console.error(
            'Aviso: há e-mail com caracteres incomuns, mostrados como \\u{...}. Pode imitar o de outra pessoa: ' +
                'só o mantenha como barbeiro depois de conferir com ela.',
        );
    }
}

// O nome é digitado pelo usuário: poderia trazer comandos do terminal.
const describe = ({ name, email }: User) => `${cleanName(name)} <${showEmail(email)}>`.trim();

async function promote(email: string): Promise<boolean> {
    const { user, changed } = await new PromoteProviderService(new UserRepository()).execute({ email });
    console.log(changed ? `${describe(user)} agora é barbeiro.` : `${describe(user)} já era barbeiro. Nada mudou.`);
    warnUnusual(user.email);
    return true;
}

async function remove(email: string): Promise<boolean> {
    const removeProvider = new RemoveProviderService(new UserRepository(), new AppointmentsRepository());
    const { user, changed, activeAppointments } = await removeProvider.execute({ email });
    warnUnusual(user.email);

    if (activeAppointments > 0) {
        console.error(
            `${describe(user)} continua barbeiro: tem ${activeAppointments} agendamento(s) futuro(s) ativo(s). ` +
                'Peça que os cancele na agenda, ou feche os dias, e rode o comando de novo.',
        );
        return false;
    }

    console.log(changed ? `${describe(user)} deixou de ser barbeiro.` : `${describe(user)} não era barbeiro. Nada mudou.`);
    return true;
}

async function list(): Promise<void> {
    const providers = await new UserRepository().findAllProviders();

    if (providers.length === 0) {
        console.log('Nenhum barbeiro.');
    }

    providers.map(describe).sort((a, b) => a.localeCompare(b)).forEach(provider => console.log(provider));
    warnUnusual(...providers.map(({ email }) => email));
}

async function clearCache(): Promise<void> {
    try {
        await clearCachedLists('providers-list');
    } catch (err) {
        const { message, code } = Object(err);
        console.error(
            `Aviso: a lista de barbeiros em cache não foi apagada (Redis: ${message || code}). ` +
                'Ela pode ficar desatualizada por até 1 hora; rodar o comando de novo também a apaga.',
        );
    }
}

/** Devolve se deu certo; os erros do banco seguem para quem chama. */
export default async function manageProviders([action, email, ...extra]: string[]): Promise<boolean> {
    const command = new Map([['promote', promote], ['remove', remove]]).get(action);
    const valid = command ? email && extra.length === 0 : action === 'list' && email === undefined;

    if (!valid) {
        console.error(USAGE);
        return false;
    }

    try {
        await initializeDataSource();

        if (!command) {
            await list();
            return true;
        }

        const done = await command(email);
        // Mesmo sem mudança: repetir o comando corrige uma limpeza que falhou.
        await clearCache();
        return done;
    } catch (err) {
        if (err instanceof AppError && err.statusCode === 404) {
            console.error(`Nenhum usuário com o e-mail ${showEmail(email)}.`);
            warnUnusual(email);
            return false;
        }
        throw err;
    } finally {
        if (AppDataSource.isInitialized) {
            await AppDataSource.destroy();
        }
    }
}
