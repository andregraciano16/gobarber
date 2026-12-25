// Sobe a API compilada e testa cadastro, login, barbeiros, agendamento, cancelamento, dias fechados, notificações e exclusão
// da conta.
// Não chame /password/forgot aqui: o driver de e-mail padrão (ethereal) sai para a internet.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';

const url = 'http://127.0.0.1:3333';
// Dentro dos limites de 20 agendamentos por cliente e 20 cadastros por IP em 1 hora.
const ROUNDS = 18;
const CLIENTS = 8;
const REMOVALS = 6;
const request = (path, options = {}) =>
    fetch(url + path, { ...options, signal: AbortSignal.timeout(10_000) });
const post = (body, headers) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
});

async function expectOk(path, options, status = 200) {
    const response = await request(path, options);
    const body = await response.text();
    console.log(`${options.method || 'GET'} ${path} -> ${response.status}`);
    if (response.status !== status) {
        throw new Error(`Esperava ${status} em ${path}, veio ${response.status}: ${body}`);
    }
    return body && JSON.parse(body);
}

// O comando do dono, também compilado. Sem spawnSync: parado, este processo não veria a API fechar as conexões ociosas, e o
// próximo pedido falharia.
async function runProviders(...args) {
    let output = '';
    const command = spawn(process.execPath, ['dist/shared/infra/cli/providers.js', ...args]);
    command.stdout.setEncoding('utf8').on('data', data => (output += data));
    command.stderr.setEncoding('utf8').on('data', data => (output += data));
    const [code] = await once(command, 'close');
    console.log(`providers ${args.join(' ')} -> ${code}: ${output.trim()}`);
    // Sem o Redis o comando só avisa; aqui ele está de pé.
    if (output.includes('Aviso')) throw new Error('O comando não limpou o cache');
    return { code, output };
}

async function providers(args, status = 0) {
    const { code, output } = await runProviders(...args);
    if (code !== status) throw new Error(`Esperava o código ${status}, veio ${code}`);
    return output;
}

// A porta é fixa: se algo já responde nela, o teste não seria da API que vamos subir.
if (await request('/').then(() => true, () => false)) {
    console.error('A porta 3333 já está em uso');
    process.exit(1);
}

// Fecha dias enquanto clientes diferentes agendam horários diferentes neles, no Postgres real.
async function closeWhileBooking(providerId, providerHeaders, password) {
    const clients = await Promise.all(
        Array.from({ length: CLIENTS }, async (_, index) => {
            const email = `corrida${index}@example.com`;
            await expectOk('/users', post({ name: `Corrida ${index}`, email, password }));
            const { token } = await expectOk('/sessions', post({ email, password }));
            return { headers: { Authorization: `Bearer ${token}` }, booked: 0 };
        }),
    );

    for (let round = 0; round < ROUNDS; round += 1) {
        const date = new Date();
        // Depois de amanhã em diante: amanhã é o dia do teste principal.
        date.setUTCDate(date.getUTCDate() + 2 + round);
        const bookings = clients.map(async (client, index) => {
            // Das 8h às 15h em America/Sao_Paulo.
            const hour = new Date(date);
            hour.setUTCHours(11 + index, 0, 0, 0);
            const { status } = await request('/appointments', post({ providerId, date: hour }, client.headers));
            if (status !== 200 && status !== 400) throw new Error(`Agendar na corrida respondeu ${status}`);
            if (status === 200) client.booked += 1;
        });
        // O atraso varia: o fechamento chega antes, durante e depois das gravações.
        const closing = sleep((round % 10) * 4).then(() =>
            expectOk(`/closed-days/${date.toISOString().slice(0, 10)}`, { method: 'PUT', headers: providerHeaders }, 204),
        );
        await Promise.all([...bookings, closing]);
    }

    for (const { headers, booked } of clients) {
        // Só têm agendamentos nos dias fechados.
        const appointments = await expectOk('/appointments?include_canceled=true', { headers });
        const active = appointments.filter(appointment => !appointment.canceled_by_provider);
        if (active.length > 0) throw new Error(`Agendamento ativo em dia fechado: ${JSON.stringify(active)}`);
        // Cada aviso traz o dia e a hora: um repetido não esconde a falta de outro.
        const notices = (await expectOk('/notifications', { headers })).map(({ content }) => content);
        if (appointments.length !== booked || notices.length !== booked || new Set(notices).size !== booked) {
            throw new Error(`De ${booked} agendados, ${appointments.length} cancelados e ${notices.length} avisos`);
        }
    }
    console.log(`Corrida: ${clients.reduce((total, { booked }) => total + booked, 0)} de ${ROUNDS * CLIENTS} agendados e cancelados`);
}

async function connect() {
    const { DB_HOST: host, DB_PORT: port, DB_USER, DB_PASS, DB_NAME: database } = process.env;
    const db = new pg.Client({ host, port: Number(port), user: DB_USER, password: DB_PASS, database });
    await db.connect();
    return db;
}

// Espera até a API ter essa quantidade de conexões paradas em locks.
async function waiting(db, count) {
    const limit = Date.now() + 8_000;
    const query = 'SELECT count(DISTINCT pid)::int AS total FROM pg_locks WHERE NOT granted';
    while ((await db.query(query)).rows[0].total < count) {
        if (Date.now() > limit) throw new Error(`Menos de ${count} conexões esperando a linha`);
        await sleep(10);
    }
}

// Remove um barbeiro pelo comando enquanto clientes agendam com ele. O processo demora a subir, e a sobreposição dependeria
// da sorte: esta conexão segura a linha do barbeiro até os dois lados esperarem por ela, e então os solta juntos.
async function removeWhileBooking(password) {
    const signup = async name => {
        const email = `${name}@example.com`;
        await expectOk('/users', post({ name, email, password }));
        const { token, user } = await expectOk('/sessions', post({ email, password }));
        return { id: user.id, email, headers: { Authorization: `Bearer ${token}` } };
    };
    const provider = await signup('remocao');
    const clients = await Promise.all(['remocao0', 'remocao1', 'remocao2'].map(signup));

    const db = await connect();
    // Um dia para cada cliente: no mesmo dia, um esperaria o outro, e não a linha.
    const book = () =>
        Promise.all(clients.map(async ({ headers }, index) => {
            const date = new Date();
            date.setUTCDate(date.getUTCDate() + 1 + index);
            date.setUTCHours(15, 0, 0, 0);
            return (await request('/appointments', post({ providerId: provider.id, date }, headers))).status;
        }));

    const outcomes = { removido: 0, mantido: 0 };
    try {
        for (let round = 0; round < REMOVALS; round += 1) {
            await db.query('DELETE FROM appointments WHERE provider_id = $1', [provider.id]);
            await db.query('UPDATE users SET is_provider = true WHERE id = $1', [provider.id]);
            await db.query('BEGIN');
            await db.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [provider.id]);

            // Quem entra primeiro na fila se alterna, para os dois desfechos acontecerem.
            let removal;
            let bookings;
            if (round % 2 === 0) {
                removal = runProviders('remove', provider.email);
                await waiting(db, 1);
                bookings = book();
            } else {
                bookings = book();
                await waiting(db, clients.length);
                removal = runProviders('remove', provider.email);
            }
            await waiting(db, clients.length + 1);
            await db.query('COMMIT');

            const [{ code }, statuses] = await Promise.all([removal, bookings]);
            const { rows: [{ is_provider: kept, active }] } = await db.query(
                `SELECT is_provider, (SELECT count(*)::int FROM appointments
                 WHERE provider_id = users.id AND canceled_at IS NULL AND date > now()) AS active
                 FROM users WHERE id = $1`,
                [provider.id],
            );
            const summary = `código ${code}, POSTs ${statuses}, ${kept ? 'mantido' : 'removido'}, ${active} ativo(s)`;
            console.log(`Remoção ${round + 1}: ${summary}`);
            const booked = statuses.filter(status => status === 200).length;
            const refused = statuses.filter(status => status === 400).length;
            // Ou continua barbeiro por causa dos agendamentos, ou sai sem nenhum.
            if (code !== (kept ? 1 : 0) || kept !== active > 0 || booked !== active || booked + refused !== statuses.length) {
                throw new Error(`Remoção e agendamentos simultâneos: ${summary}`);
            }
            outcomes[kept ? 'mantido' : 'removido'] += 1;
        }
    } finally {
        await db.end();
    }
    if (!outcomes.removido || !outcomes.mantido) {
        throw new Error(`A corrida deveria ter os dois desfechos: ${JSON.stringify(outcomes)}`);
    }
}

// Exclui contas, sozinhas e ao mesmo tempo que outros pedidos, com a mesma espera da remoção acima.
async function deleteAccounts(password) {
    const db = await connect();
    let total = 0;
    // Direto no banco, com a senha de outra conta, por causa do limite de cadastros.
    const create = async isProvider => {
        total += 1;
        const name = `Exclusao ${total} da Silva`;
        const email = `exclusao${total}@example.com`;
        const { rows: [{ id }] } = await db.query(
            `INSERT INTO users (name, email, password, avatar, is_provider)
             SELECT $1, $2, password, 'foto-do-teste.jpg', $3 FROM users WHERE email = 'ci@example.com' RETURNING id`,
            [name, email, isProvider],
        );
        const { token } = await expectOk('/sessions', post({ email, password }));
        return { id, name, email, headers: { Authorization: `Bearer ${token}` } };
    };
    // Das 9h em diante, daqui a 2 dias, em America/Sao_Paulo.
    const at = index => {
        const date = new Date();
        date.setUTCDate(date.getUTCDate() + 2);
        date.setUTCHours(12 + index, 0, 0, 0);
        return date;
    };
    const status = async (path, options) => (await request(path, options)).status;
    const remove = ({ headers }) => status('/profile/deletion', post({ password }, headers));
    const book = (client, provider, index = 0) =>
        status('/appointments', post({ providerId: provider.id, date: at(index) }, client.headers));

    const checkDeleted = async ({ id, name, headers }) => {
        const { rows: [left] } = await db.query(
            `SELECT num_nonnulls(name, email, password, avatar) AS data, deleted_at IS NOT NULL AS deleted,
             (SELECT count(*)::int FROM appointments WHERE $1 IN (user_id, provider_id) AND canceled_at IS NULL) AS active,
             (SELECT count(*)::int FROM notifications WHERE content LIKE '%' || $2 || '%' OR recipient_id = $1) AS notices
             FROM users WHERE id = $1`,
            [id, name],
        );
        if (!left?.deleted || left.data || left.active || left.notices) {
            throw new Error(`Sobrou algo da conta excluída: ${JSON.stringify(left)}`);
        }
        await expectOk('/profile', { headers }, 401);
    };

    // [quem é excluído, o que se segura, o outro pedido, os códigos de cada ordem (exclusão e outro pedido)]
    const lockUser = 'SELECT id FROM users WHERE id = $1 FOR UPDATE';
    const lockAppointments = 'SELECT id FROM appointments WHERE user_id = $1 ORDER BY id FOR UPDATE';
    const day = at(0).toISOString().slice(0, 10);
    const closeDay = provider => status(`/closed-days/${day}`, { method: 'PUT', headers: provider.headers });
    const removeProvider = (_, provider) => remove(provider);
    const races = {
        'cliente x agendar': ['client', lockUser, book, ['204,401', '204,200']],
        'barbeiro x agendar': ['provider', lockUser, book, ['204,400', '204,200']],
        'cliente x fechar dia': ['client', lockAppointments, (_, provider) => closeDay(provider), ['204,204', '204,204']],
        'barbeiro x fechar dia': ['provider', lockUser, (_, provider) => closeDay(provider), ['204,401', '204,204']],
        'cliente x barbeiro': ['client', lockAppointments, removeProvider, ['204,204', '204,204']],
        'duas exclusões': ['client', lockUser, client => remove(client), ['204,401', '401,204']],
    };

    try {
        const [client, provider] = [await create(false), await create(true)];
        if ((await book(client, provider)) !== 200) throw new Error('O agendamento antes da exclusão falhou');
        const preview = await expectOk('/profile/deletion', { headers: client.headers });
        if (preview.as_client !== 1 || preview.as_provider !== 0) throw new Error(`Prévia: ${JSON.stringify(preview)}`);
        await expectOk('/profile/deletion', post({ password: 'errada' }, client.headers), 400);
        await expectOk('/profile/deletion', post({ password }, client.headers), 204);
        await checkDeleted(client);
        const [notice, ...others] = await expectOk('/notifications', { headers: provider.headers });
        if (!notice?.content.endsWith('cancelado por: Um cliente') || others.length > 0) {
            throw new Error('O barbeiro deveria ter só o aviso do cancelamento, sem o nome');
        }
        const date = at(0);
        const query = `year=${date.getUTCFullYear()}&month=${date.getUTCMonth() + 1}&day=${date.getUTCDate()}`;
        const [kept] = await expectOk(`/appointments/me?${query}`, { headers: provider.headers });
        if (kept?.user !== null || !kept.canceled_at) throw new Error('A agenda deveria manter o cancelado, sem o cliente');
        await expectOk('/sessions', post({ email: client.email, password }), 401);
        const again = await expectOk('/users', post({ name: 'De novo', email: client.email, password }));
        if (again.id === client.id || again.is_provider) throw new Error('O novo cadastro herdou algo do excluído');

        for (const [name, [who, lock, other, expected]] of Object.entries(races)) {
            for (const [order, statuses] of expected.entries()) {
                const people = { client: await create(false), provider: await create(true) };
                const { client: booker, provider: booked } = people;
                const target = people[who];
                if (other !== book && ((await book(booker, booked, 1)) !== 200 || (await book(booker, booked, 2)) !== 200)) {
                    throw new Error('O agendamento antes da corrida falhou');
                }
                const steps = [() => remove(target), () => other(booker, booked)];

                await db.query('BEGIN');
                await db.query(lock, [target.id]);
                const results = [];
                results[order] = steps[order]();
                await waiting(db, 1);
                results[1 - order] = steps[1 - order]();
                await waiting(db, 2);
                await db.query('COMMIT');

                const codes = (await Promise.all(results)).join();
                console.log(`${name}, ${order ? 'exclusão depois' : 'exclusão antes'}: ${codes}`);
                if (codes !== statuses) throw new Error(`Esperava ${statuses}`);
                await checkDeleted(target);
                if (other === removeProvider) await checkDeleted(booked);
            }
        }
    } finally {
        await db.end();
    }
}

let log = '';
const api = spawn(process.execPath, ['dist/shared/infra/http/server.js']);
api.stdout.on('data', data => (log += data));
api.stderr.on('data', data => (log += data));

try {
    const limit = Date.now() + 30_000;
    while (!(await request('/providers').then(() => true, () => false))) {
        if (api.exitCode !== null) throw new Error('A API encerrou antes de responder');
        if (Date.now() > limit) throw new Error('A API não respondeu em 30 s');
        await sleep(500);
    }

    const user = { name: 'Teste CI', email: 'ci@example.com', password: 'senha-do-ci' };
    await expectOk('/users', post(user));
    await expectOk('/users', post({ ...user, name: 'Prestador CI', email: 'prestador@example.com' }));
    const { token } = await expectOk('/sessions', post({ email: user.email, password: user.password }));
    const headers = { Authorization: `Bearer ${token}` };
    const session = post({ email: 'prestador@example.com', password: user.password });
    const { token: providerToken, user: { id: providerId } } = await expectOk('/sessions', session);
    const providerHeaders = { Authorization: `Bearer ${providerToken}` };

    // 15h UTC de amanhã: dentro do expediente em America/Sao_Paulo e sempre no prazo de cancelamento.
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 1);
    date.setUTCHours(15, 0, 0, 0);
    const appointment = post({ providerId, date }, headers);
    const day = `year=${date.getUTCFullYear()}&month=${date.getUTCMonth() + 1}&day=${date.getUTCDate()}`;
    const closedDay = `/closed-days/${date.toISOString().slice(0, 10)}`;

    // Quem se cadastra é cliente: fora da lista, sem agenda e sem receber agendamentos.
    if ((await expectOk('/providers', { headers })).length > 0) throw new Error('Um cliente apareceu como barbeiro');
    await expectOk('/appointments', appointment, 400);
    await expectOk(`/providers/${providerId}/day-availability?${day}`, { headers }, 404);
    await expectOk(`/appointments/me?${day}`, { headers: providerHeaders }, 403);
    await expectOk(closedDay, { method: 'PUT', headers: providerHeaders }, 403);
    await providers(['promote', 'ninguem@example.com'], 1);
    await providers(['promote', 'PRESTADOR@example.com']);
    if (!(await providers(['list'])).includes('prestador@example.com')) throw new Error('O comando não listou o promovido');

    // Vale na hora, com o token de antes e apesar da lista em cache.
    const [provider, ...others] = await expectOk('/providers', { headers });
    if (provider?.id !== providerId || others.length > 0) throw new Error('A lista deveria ter só o promovido');
    const profile = await expectOk('/profile', { headers: providerHeaders });
    if (profile.is_provider !== true || 'password' in profile) throw new Error('Perfil inesperado');
    await expectOk(`/appointments/me?${day}`, { headers: providerHeaders });

    await expectOk('/appointments', appointment);
    await providers(['remove', 'prestador@example.com'], 1);
    const [{ id }] = await expectOk('/appointments', { headers });
    await expectOk(`/appointments/${id}/cancel`, { method: 'PATCH', headers }, 204);
    // O horário liberado pode ser agendado de novo.
    await expectOk('/appointments', appointment);
    const notices = await expectOk('/notifications', { headers: providerHeaders });
    if (notices.length !== 3) throw new Error(`Esperava 3 notificações, vieram ${notices.length}`);
    const [{ id: noticeId }] = notices;
    const read = post({ ids: [noticeId] }, providerHeaders);
    await expectOk('/notifications/read', { ...read, method: 'PATCH' }, 204);
    const unread = await expectOk('/notifications', { headers: providerHeaders });
    if (unread.some(notice => notice.id === noticeId)) throw new Error('A notificação lida continua na lista');

    // Cancelado pelo prestador: o cliente é avisado, e o horário segue ocupado.
    const [{ id: activeId }] = await expectOk('/appointments', { headers });
    await expectOk(`/appointments/${activeId}/cancel`, { method: 'PATCH', headers: providerHeaders }, 204);
    await expectOk('/appointments', appointment, 400);
    const hours = await expectOk(`/providers/${provider.id}/day-availability?${day}`, { headers });
    // Os outros livres mostram que a consulta é do dia certo.
    const free = hours.filter(({ available }) => available).map(hour => hour.date);
    if (hours.length !== 10 || free.length !== 9 || free.includes(date.toISOString())) {
        throw new Error('O horário cancelado pelo prestador deveria ser o único indisponível');
    }
    const [canceled] = await expectOk('/appointments?include_canceled=true', { headers });
    if (canceled?.id !== activeId || !canceled.canceled_by_provider) {
        throw new Error('O cliente não vê o cancelamento feito pelo prestador');
    }
    const clientNotices = await expectOk('/notifications', { headers });
    if (clientNotices.length !== 1) throw new Error(`Esperava 1 aviso ao cliente, vieram ${clientNotices.length}`);

    // Liberado pelo prestador, o horário volta a aceitar agendamento.
    await expectOk(`/appointments/${activeId}/release`, { method: 'PATCH', headers: providerHeaders }, 204);
    await expectOk('/appointments', appointment);

    // Dia fechado: cancela o agendamento, avisa o cliente e recusa outros até reabrir.
    await expectOk(closedDay, { method: 'PUT', headers: providerHeaders }, 204);
    await expectOk('/appointments', appointment, 400);
    const closedHours = await expectOk(`/providers/${provider.id}/day-availability?${day}`, { headers });
    if (closedHours.length !== 10 || closedHours.some(({ available }) => available)) {
        throw new Error('O dia fechado deveria ter os 10 horários indisponíveis');
    }
    const closedDays = await expectOk(`/closed-days?${day}`, { headers: providerHeaders });
    if (closedDays.length !== 1 || !closedDay.endsWith(closedDays[0])) {
        throw new Error(`Esperava só o dia fechado, vieram ${JSON.stringify(closedDays)}`);
    }
    const closingNotices = await expectOk('/notifications', { headers });
    if (closingNotices.length !== 2) throw new Error(`Esperava 2 avisos ao cliente, vieram ${closingNotices.length}`);
    await expectOk(closedDay, { method: 'DELETE', headers: providerHeaders }, 204);
    await expectOk('/appointments', appointment);

    await closeWhileBooking(provider.id, providerHeaders, user.password);

    // Sem agendamentos futuros ele pode deixar de ser barbeiro, e a sessão continua.
    await expectOk(closedDay, { method: 'PUT', headers: providerHeaders }, 204);
    await providers(['remove', 'prestador@example.com']);
    if ((await expectOk('/providers', { headers })).length > 0) throw new Error('O removido continua na lista');
    await expectOk(`/appointments/me?${day}`, { headers: providerHeaders }, 403);
    await expectOk('/appointments', { headers: providerHeaders });

    await removeWhileBooking(user.password);
    await deleteAccounts(user.password);
} catch (error) {
    console.error(error);
    console.error(`--- Log da API ---\n${log}`);
    process.exitCode = 1;
} finally {
    api.kill();
}
