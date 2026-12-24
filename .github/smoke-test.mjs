// Sobe a API compilada e testa cadastro, login, agendamento, cancelamento, dias fechados e notificações.
// Não chame /password/forgot aqui: o driver de e-mail padrão (ethereal) sai para a internet.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const url = 'http://127.0.0.1:3333';
// Dentro dos limites de 20 agendamentos por cliente e 20 cadastros por IP em 1 hora.
const ROUNDS = 18;
const CLIENTS = 8;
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
    const [provider] = await expectOk('/providers', { headers });

    // 15h UTC de amanhã: dentro do expediente em America/Sao_Paulo e sempre no prazo de cancelamento.
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 1);
    date.setUTCHours(15, 0, 0, 0);
    const appointment = post({ providerId: provider.id, date }, headers);
    await expectOk('/appointments', appointment);
    const [{ id }] = await expectOk('/appointments', { headers });
    await expectOk(`/appointments/${id}/cancel`, { method: 'PATCH', headers }, 204);
    // O horário liberado pode ser agendado de novo.
    await expectOk('/appointments', appointment);
    const session = post({ email: 'prestador@example.com', password: user.password });
    const { token: providerToken } = await expectOk('/sessions', session);
    const providerHeaders = { Authorization: `Bearer ${providerToken}` };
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
    const day = `year=${date.getUTCFullYear()}&month=${date.getUTCMonth() + 1}&day=${date.getUTCDate()}`;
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
    const closedDay = `/closed-days/${date.toISOString().slice(0, 10)}`;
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
} catch (error) {
    console.error(error);
    console.error(`--- Log da API ---\n${log}`);
    process.exitCode = 1;
} finally {
    api.kill();
}
