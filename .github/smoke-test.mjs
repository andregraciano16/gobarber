// Sobe a API compilada e testa cadastro, login, agendamento, cancelamento e notificações.
// Não chame /password/forgot aqui: o driver de e-mail padrão (ethereal) sai para a internet.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const url = 'http://127.0.0.1:3333';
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
} catch (error) {
    console.error(error);
    console.error(`--- Log da API ---\n${log}`);
    process.exitCode = 1;
} finally {
    api.kill();
}
