# Recuperação de senha

**RF**

- O usuário deve poder recuperar sua senha informando o e-mail.
- O usuário deve receber um email com instruções de recuperação de senha;
- O usuário deve poder resetar sua senha.

**RNF**

- Utilizar o Ethereal para testar envios em ambiente de dev.
- Utilizar um serviço SMTP, à escolha, para envios em produção.
- O envio de e-mails deve acontecer em segundo plano (background job).

**RN**

- O link enviado por e-mail para resetar senha, deve expirar em 2h;
- Os links já enviados deixam de valer quando o usuário troca seu e-mail ou sua senha;
- Cada link vale para uma única redefinição, mesmo com pedidos simultâneos;
- O usuário precisa confirmar a nova senha ao resetar sua senha;
- Redefinir a senha encerra na hora todas as sessões abertas do usuário, mesmo que a nova senha seja igual à anterior;

# Atualização do perfil


**RF**

- O usuário deve poder atualizar seu nome, e-mail e senha;

**RN**

- O nome tem no máximo 100 caracteres, no cadastro e no perfil.
- O usuário não pode alterar seu e-mail para um e-mail já utilizado.
- E-mails não diferenciam maiúsculas de minúsculas (são gravados em minúsculas) no cadastro, no login, na recuperação de senha e no perfil; mudar só a caixa do próprio e-mail não exige a senha.
- Para alterar seu e-mail, o usuário deve informar sua senha atual.
- Para atualizar sua senha, o usuário deve atualizar sua senha antiga.
- Para atualizar sua senha, o usuário precisa confirmar a nova senha.
- Trocar a senha encerra na hora todas as sessões abertas; quem trocou continua conectado com o `token` novo que vem na resposta do `PUT /profile` (o campo só aparece quando a senha muda). Trocar nome, e-mail ou foto não encerra sessões.
- Se a senha mudar enquanto outra troca de senha ou de e-mail está em andamento, esta é recusada como senha atual incorreta.

# Exclusão da conta

**RF**

- O usuário deve poder excluir a própria conta e, antes, ver quantos agendamentos futuros serão cancelados.

**RN**

- A exclusão pede a senha atual e é imediata e definitiva: não há prazo para desistir nem como recuperar a conta.
- O cadastro fica no banco sem nome, e-mail, senha nem foto, só para os agendamentos continuarem ligados a ele. Isso não torna a pessoa irreconhecível: o id é o mesmo, e com ele um backup antigo diz quem era; o barbeiro também pode lembrar pelo dia e hora. Para o resto do sistema a conta não existe mais: as sessões, os links de senha e o login deixam de valer, e ninguém a vê nas listas.
- Os agendamentos futuros são cancelados, inclusive a menos de 2 horas, e a outra parte é avisada sem o nome. Os do cliente liberam o horário; os do barbeiro continuam na lista do cliente como cancelados por ele. Os já iniciados e os passados não mudam.
- São apagados os dias fechados do barbeiro e os avisos que a pessoa recebeu ou causou. Assim, a outra parte perde também os que ainda não tinha lido, menos os da própria exclusão.
- Nos agendamentos que ficam, o cliente ou o prestador excluído aparece como `null`.
- O mesmo e-mail pode se cadastrar de novo: é outra conta, de cliente, e não herda nada.


# Barbeiros

**RN**

- Todo cadastro começa como cliente. Só o dono torna alguém barbeiro (o prestador, neste documento), pelo [comando](#comando-dos-barbeiros); a API não aceita o campo no cadastro nem no perfil.
- O barbeiro continua podendo agendar como cliente com outros barbeiros.
- Só barbeiros aparecem na lista, têm disponibilidade, recebem agendamentos, veem a agenda e fecham dias.
- Promover ou remover vale na requisição seguinte, sem precisar entrar de novo.
- Quem tem agendamento futuro ativo na agenda não pode deixar de ser barbeiro, nem com um agendamento feito no mesmo instante. A [exclusão da conta](#exclusão-da-conta) é a exceção: ela os cancela.
- Quem deixou de ser barbeiro ainda cancela e libera os horários da agenda que teve.

# Painel do prestador

**RF**

- O usuário deve poder listar seus agendamentos em um dia específicos.
- O pestador deve receber uma notificação sempre que houver um novo agendamento ou um cancelamento.
- O prestador deve poder listar todas as notificações não lidas.
- O prestador deve poder cancelar um agendamento da própria agenda.
- O prestador deve poder liberar um horário que cancelou.
- O prestador deve poder fechar um dia inteiro, reabri-lo e listar os dias fechados de um mês.

**RNF**

- Os agendamentos do prestador no dia devem ser armazenados em cache.
- As notificações do prestador devem ser armazenadas no Postgres (tabela `notifications`).
- O web consulta as notificações não lidas do prestador ao abrir, ao voltar à aba e a cada 60 s enquanto ela está visível.

**RN**

- A notificação deve ter um status de lida ou não lida para que o prestador possa controlar.
- O aviso traz o nome do cliente no fim ("Novo agendamento para 29/12/2026 às 09:00: Ana Souza" ou "Agendamento de 29/12/2026 às 09:00 cancelado por: Ana Souza"), sem caracteres invisíveis e cortado em 40 caracteres; sem o nome, "Um cliente". Se o aviso falhar, o agendamento ou o cancelamento vale mesmo assim.
- O prestador cancela até o início do horário, pelo relógio da API; dali em diante, não.
- Cancelado pelo prestador, o horário continua ocupado: ninguém o agenda, nem o mesmo cliente. O prestador pode liberá-lo até o início do horário; aí ele fica livre para qualquer cliente. O agendamento continua cancelado, e nada muda na lista do cliente.
- O prestador fecha de hoje até o mesmo dia do ano seguinte (em 29/02, até 28/02), no fuso do negócio. O dia fechado não aceita agendamentos, e os ativos que ainda não começaram são cancelados como se ele cancelasse um a um, com um aviso por agendamento. Os já iniciados ficam. Se o fechamento falhar no meio, nada muda. Se a API cair depois de fechar e antes de avisar todos, os avisos que faltavam se perdem.
- Reabrir não traz de volta os agendamentos cancelados. Os horários que o fechamento cancelou ficam livres; os que o prestador cancelou um a um continuam ocupados até ele liberar.
- O cliente é avisado: "Seu horário de 29/12/2026 às 14:00 foi cancelado pelo cabeleireiro: Ana" (sem o nome, a frase termina em "cabeleireiro"). O nome e a falha do aviso seguem as regras acima. Se o cliente foi excluído, não há aviso.
- Cada usuário vê e marca como lidas só as próprias notificações. A lista traz as 50 não lidas mais recentes.
- A agenda do prestador mostra apenas nome e foto dos clientes, sem e-mail nem outros dados pessoais.
- A agenda também mostra os agendamentos cancelados e diz quais foram cancelados pelo prestador e quais desses tiveram o horário liberado. No mesmo horário, o ativo vem primeiro e depois os cancelados, do mais recente ao mais antigo.

# Agendamento de serviço

**RF**

- O usuário deve poder listar todos os prestadores de serviço cadastrados, menos ele mesmo.
- O usuário deve poder listar todos os dias de um mês com pelo menos um horário disponível de um prestador.
- O usuário deve poder listar horários disponíveis em um dia específico de um prestador.
- O usuário deve poder realizar um novo agendamento com um prestador.
- O usuário deve poder listar seus próximos agendamentos.
- O usuário deve poder cancelar um agendamento seu.
- O usuário deve ser avisado quando o prestador cancelar.

**RNF**

- A listagem de prestadores deve ser armazenada em cache.

**RN**

- Cada agendamento deve durar 1h exatamente.
- Os agendamentos devem estar disponíveis entre 8h às 18h (Primeiro às 8h, último às 17h).
- O usuário não pode agendar em um horário já ocupado nem em um dia fechado pelo prestador. A mensagem é a mesma nos dois casos.
- O usuário não pode ter dois agendamentos no mesmo horário, mesmo com prestadores diferentes.
- O usuário não pode agendar em um horário que já passou.
- O usuário não pode agendar serviço consigo mesmo.
- O cliente cancela até 2 horas antes do horário (exatamente 2 horas ainda vale), pelo relógio da API. A regra do prestador está no [Painel do prestador](#painel-do-prestador).
- Cancelado pelo cliente, o horário é liberado na hora, para ele ou para outro. O agendamento cancelado não volta a valer: é preciso agendar de novo.
- Cancelado pelo prestador, o cliente pode agendar com outro prestador na mesma hora.
- Cancelar de novo não é erro, não gera outro aviso e não muda quem cancelou. Se cliente e prestador cancelarem ao mesmo tempo, vale o primeiro.
- Dias e horas seguem um fuso único, o do negócio (`APP_TIMEZONE`), qualquer que seja o fuso do servidor, do banco ou do aparelho do usuário. Só o dia marcado como "hoje" no calendário do web e do app ainda é o do aparelho.
- A listagem de prestadores mostra apenas nome e foto, sem e-mail nem outros dados pessoais.

## Rotas

Todas exigem login. Com a conta excluída, respondem 401 com `Invalid JWT token`. `GET /appointments/me` e as de `/closed-days` são só para barbeiros: aos outros, respondem 403 com `Only providers can access this resource`, e a sessão continua valendo.

| Rota | Resposta |
| --- | --- |
| `GET /appointments` | Próximos agendamentos ativos do cliente, do mais próximo ao mais distante: `id`, `date` (ISO 8601 em UTC), `local_date` ("yyyy-MM-dd") e `time` ("HH:mm") no fuso do negócio, `cancelable` (ainda está no prazo) e `provider` (`id`, `name` e `avatar_url`, ou `null` se ele excluiu a conta) |
| `GET /appointments?include_canceled=true` | O mesmo, mais os cancelados pelo prestador desde o início do dia de hoje, com `cancelable` falso. Cada item ganha `canceled_by_provider`. `false` equivale a não enviar o parâmetro |
| `POST /appointments` | Cria o agendamento. `providerId` e `date` são obrigatórios; 400 com `Provider not found` se ele não existe ou não é barbeiro |
| `PATCH /appointments/:id/cancel` | 204 sem corpo, também se já estava cancelado; 404 se não existe ou se quem pede não é o cliente nem o prestador dele; 400 fora do prazo de quem pede |
| `PATCH /appointments/:id/release` | Libera o horário que o prestador cancelou. 204 sem corpo, também se já estava livre (liberado antes ou cancelado pelo cliente); 404 se não existe ou se quem pede não é o prestador dele; 400 se está ativo ou se o horário já começou |
| `GET /appointments/me?year=&month=&day=` | Agenda do prestador no dia. `canceled_at` é `null` nos ativos, `canceled_by_provider` diz se foi o prestador que cancelou, e `slot_released`, se ele liberou o horário ou se o cancelamento veio do fechamento do dia. `user` traz `id`, `name` e `avatar_url`, ou `null` se o cliente excluiu a conta |
| `GET /closed-days?year=&month=` | Dias que o usuário fechou no mês, em ordem: `["2026-12-29", ...]` |
| `PUT /closed-days/:day` | Fecha o dia ("yyyy-MM-dd") na agenda de quem pede. 204 sem corpo, também se já estava fechado, sem avisar de novo; 400 se o dia já passou ou está a mais de 1 ano |
| `DELETE /closed-days/:day` | Reabre o dia. 204 sem corpo, também se já estava aberto |
| `GET /providers` | Barbeiros, menos quem pede: `id`, `name` e `avatar_url` |
| `GET /providers/:providerId/month-availability?year=&month=` | Dias do mês com horário livre; os fechados vêm indisponíveis. 404 se não existe ou não é barbeiro |
| `GET /providers/:providerId/day-availability?year=&month=&day=` | Horários do dia; no dia fechado, os 10 vêm indisponíveis. 404 se não existe ou não é barbeiro |
| `GET /notifications` | Até 50 notificações não lidas do usuário, da mais recente à mais antiga: `id`, `content` e `created_at` (ISO 8601 em UTC) |
| `PATCH /notifications/read` | Marca como lidas as notificações do corpo `{"ids": [...]}` (1 a 50 UUIDs). 204 sem corpo, também se já estavam lidas; ids de outra pessoa ou inexistentes são ignorados |
| `GET /profile/deletion` | Agendamentos futuros ativos que a exclusão da conta cancelaria: `{"as_client": 1, "as_provider": 0}` |
| `POST /profile/deletion` | Exclui a conta de quem pede. Corpo `{"password": "..."}`; 204 sem corpo; 400 com `Old password does not match` se a senha não confere; 429 no [limite de tentativas](#limite-de-tentativas) |

- O usuário devolvido por `POST /users`, `POST /sessions` (em `user`), `GET /profile`, `PUT /profile` e `PATCH /users/avatar` traz `is_provider`: se ele é barbeiro.
- `year` (1970 a 9999), `month` (1 a 12) e `day` são inteiros obrigatórios, uma vez cada, e o dia precisa existir no mês. Outros parâmetros são ignorados.
- `:day` segue os mesmos limites, e o dia também precisa existir.
- Os ids são UUIDs com hifens (sem chaves nem colchetes); maiúsculas são aceitas.
- Acima de 20 agendamentos por hora, `POST /appointments` responde 429 (veja [Limite de tentativas](#limite-de-tentativas)).
- Dados inválidos respondem 400 com `"message":"Validation failed"` e o campo em `validation`; JSON malformado, 400 com `Invalid JSON`.

Quando uma consulta ao banco falha (erro 500), o log registra só o código, a tabela, a restrição e a pilha, sem os dados enviados.

# Como rodar (desenvolvimento)

1. Suba os serviços: `docker compose up -d` (Postgres 16 e Redis 7, publicados em 127.0.0.1).
2. Copie `.env.example` para `.env` e preencha `APP_SECRET`. A conexão com o banco usa `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS` e `DB_NAME` (use `127.0.0.1`, não `localhost`).
3. Instale as dependências: `yarn`.
4. Rode as migrations: `yarn migration:run`.
5. Suba a API: `yarn dev:server` (ou `yarn build && yarn start`).
6. Cadastre um usuário e torne-o barbeiro: `yarn provider:promote email@exemplo.com`.

## Comando dos barbeiros

| Desenvolvimento | Build (sem dependências de desenvolvimento) | O que faz |
| --- | --- | --- |
| `yarn provider:promote <e-mail>` | `node dist/shared/infra/cli/providers.js promote <e-mail>` | Torna barbeiro |
| `yarn provider:remove <e-mail>` | `node dist/shared/infra/cli/providers.js remove <e-mail>` | Deixa de ser barbeiro |
| `yarn provider:list` | `node dist/shared/infra/cli/providers.js list` | Lista nome e e-mail dos barbeiros |

No build, `yarn provider:dist promote <e-mail>` é o mesmo que o comando com `node`. Rode na pasta do projeto: o comando usa as variáveis `DB_*` e `REDIS_*` do `.env`.

- **Antes de promover, peça à pessoa que redefina a senha por "Esqueci minha senha"**, a não ser que ela confirme, por outro meio, que criou a conta e que consegue entrar. Confirmar só o e-mail não basta: o cadastro não o verifica, e outro pode ter criado a conta com o e-mail dela; promovido, ele veria a agenda e os nomes dos clientes. Redefinir encerra as sessões de quem a criou.
- Digite o e-mail em vez de colar. Se colar, confira os símbolos: o terminal pode interpretar alguns (`$`, `&`, `;`, `|`, aspas, crases) e rodar outra coisa.
- O que não for letra sem acento, número ou símbolo comum aparece no e-mail como `\u{43e}` (aqui, um "o" cirílico), com um aviso: pode ser uma conta que imita a de outra pessoa.
- Maiúsculas não importam, e repetir não é erro. O código de saída é diferente de zero se o e-mail não existe, se a remoção foi recusada ou se algo falhou.
- A remoção é recusada enquanto houver agendamento futuro ativo na agenda: o barbeiro precisa cancelá-los ou fechar os dias antes. Se ele não colaborar, veja a [remoção de emergência](#remoção-de-emergência).
- Os dias fechados continuam gravados e voltam a valer se ele for promovido de novo.
- O comando apaga a lista de barbeiros em cache. Sem o Redis, ele conclui e avisa: a lista pode ficar desatualizada por até 1 hora, mas a API já recusa agendar com quem foi removido.

### Remoção de emergência

Para tirar na hora um barbeiro mal-intencionado, mesmo com agendamentos futuros:

1. No banco, com o e-mail em minúsculas: `UPDATE users SET is_provider = false WHERE email = 'email@exemplo.com';`. Confira que a resposta é `UPDATE 1`.
2. Rode `yarn provider:remove email@exemplo.com` (ou o equivalente do build), que responde que ele não era barbeiro e apaga a lista em cache.

Ele perde a agenda e deixa de receber agendamentos, mas os que já existem continuam valendo para os clientes: avise-os, porque o sistema não avisa. Ele também continua entrando na conta, recebe os avisos de cancelamento e ainda pode cancelar esses agendamentos, se tiver guardado os ids.

## Verificação automática (CI)

A cada pull request (e a cada push no `master`), o GitHub Actions roda, em dois jobs:

- **Verificar:** checagem de tipos, lint, testes e build.
- **Integração:** migrations num banco vazio, os testes do limite de tentativas e do cache com Redis real e a API compilada respondendo a cadastro, login, promoção e remoção de barbeiros pelo comando (a remoção também simultânea a agendamentos), listagem, agendamento, cancelamento (pelo cliente e pelo prestador), liberação de horário, fechamento de dia (também simultâneo a agendamentos), notificações e exclusão da conta (também simultânea a agendamentos, a fechamento de dia e a outra exclusão).

O resultado vermelho avisa que algo falhou, mas não bloqueia o merge.

## Migrations (TypeORM 0.3)

O DataSource fica em `src/shared/infra/typeorm/data-source.ts`; os scripts abaixo já passam `-d` para o CLI.

- `yarn migration:run` — executa as pendentes
- `yarn migration:revert` — desfaz a última
- `yarn migration:show` — lista o estado
- `yarn migration:create src/shared/infra/typeorm/migrations/NomeDaMigration` — cria uma migration vazia
- `yarn migration:generate src/shared/infra/typeorm/migrations/NomeDaMigration` — gera a partir das entidades (revise o resultado: as entidades antigas divergem das migrations em FKs e nulabilidade)

**Implantação dos e-mails sem diferenciar maiúsculas** (`AddCaseInsensitiveUniqueEmailToUsers`):

1. Confira se há repetidos e resolva-os: `SELECT LOWER(email), COUNT(*) FROM users GROUP BY LOWER(email) HAVING COUNT(*) > 1;`
2. Pare a API e rode `yarn migration:run`.
3. Só então suba o código novo. Se a migration abortar, não suba: nada foi alterado, e a mensagem diz o que corrigir.

**Implantação de um agendamento por cliente em cada horário** (`AddUniqueUserDateToAppointments`):

1. Pare a API. Ela não pode rodar na versão antiga com a restrição nova: responderia 500, em vez de 400, a quem repetisse o horário.
2. Rode `yarn migration:run`. Se algum cliente já tiver dois agendamentos no mesmo horário (inclusive passados), ela aborta sem alterar nada. Para localizá-los: `SELECT user_id, date, COUNT(*), array_agg(id ORDER BY created_at) AS ids FROM appointments WHERE user_id IS NOT NULL GROUP BY user_id, date HAVING COUNT(*) > 1 ORDER BY date;`
3. Se abortar, combine com o cliente qual agendamento fica, faça um backup, apague os outros pelo id (`DELETE FROM appointments WHERE id = '...';`), avise o prestador (o sistema não avisa) e rode a migration de novo.
4. Só então suba o código novo. Ao subir, a API também apaga as agendas em cache, que ainda mostrariam os agendamentos removidos.

Publique o app antes ou junto: o anterior mostra só o erro genérico, que sugere tentar de novo.

Para voltar à versão anterior, pare a API e desfaça esta migration (`yarn migration:revert`, se for a última) antes de subir a antiga.

**Implantação do cancelamento de agendamentos** (`AddCanceledAtToAppointments`), nesta ordem:

1. Publique o web. O anterior mostra um agendamento cancelado como se estivesse ativo.
2. Pare a API.
3. Rode `yarn migration:run`. Os agendamentos existentes continuam ativos.
4. Suba a API nova.
5. Publique o app. As telas de listar e cancelar só funcionam com a API nova.

Não misture as versões da API e do banco: a API antiga com o banco novo trata um cancelado como horário ocupado e o mostra como ativo; a API nova com o banco antigo responde 500 a tudo que envolve agendamentos.

Para voltar à versão anterior:

1. Pare a API.
2. Se algum agendamento foi cancelado, `yarn migration:revert` aborta sem alterar nada, porque ele voltaria a valer. Faça um backup e apague os cancelados: `DELETE FROM appointments WHERE canceled_at IS NOT NULL;`
3. Rode `yarn migration:revert` (se esta for a última migration).
4. Suba a API antiga. O web novo pode ficar; o app novo mostra erro ao listar e ao cancelar, então volte-o também.

**Implantação do cancelamento pelo prestador** (`AddCanceledByProviderToAppointments`), nesta ordem:

1. Pare a API.
2. Rode `yarn migration:run`. Os cancelamentos existentes continuam sendo do cliente.
3. Suba a API nova. O app e o web anteriores continuam funcionando com ela.
4. Publique o app.
5. Publique o web por último: é nele que o prestador cancela, e sem o app novo o cliente não veria o cancelamento.

Não misture as versões da API e do banco: a API antiga com o banco novo mostra como livre um horário cancelado pelo prestador (e recusa quem tenta agendá-lo); a API nova com o banco antigo responde 500 a tudo que envolve agendamentos.

Para voltar à versão anterior:

1. Volte o web, para ninguém mais cancelar pela agenda. O app novo pode ficar: a API antiga ignora o parâmetro `include_canceled`.
2. Pare a API.
3. Se algum prestador cancelou, `yarn migration:revert` aborta sem alterar nada, porque os horários voltariam a ficar livres. Faça um backup, combine com os prestadores (o sistema não os avisa) e libere-os: `UPDATE appointments SET canceled_by_provider = false WHERE canceled_by_provider;`. Os agendamentos continuam cancelados.
4. Rode `yarn migration:revert` (se esta for a última migration).
5. Suba a API antiga.

**Implantação do fechamento de dias** (`AddClosedDaysAndSlotReleased`), nesta ordem:

1. Pare a API.
2. Rode `yarn migration:run`. Os horários cancelados pelos prestadores continuam ocupados.
3. Suba a API nova. O app e o web anteriores continuam funcionando com ela.
4. Publique o web. O app não muda.

Não misture as versões da API e do banco, nem deixe instâncias antigas rodando: a API antiga com o banco novo aceita agendamentos em dias fechados; a API nova com o banco antigo responde 500 a tudo que envolve agendamentos.

Para voltar à versão anterior:

1. Volte o web, para ninguém mais fechar dias nem liberar horários.
2. Pare a API.
3. Se há dias fechados de hoje em diante ou horários liberados (inclusive os que o fechamento cancelou e os que já passaram), `yarn migration:revert` aborta sem alterar nada e mostra os comandos. Faça um backup antes de rodá-los:
   - Dias fechados: voltariam a aceitar agendamentos. Combine com os prestadores (o sistema não os avisa) e apague-os.
   - Horários liberados: voltariam a ficar ocupados. O comando os mantém livres, mas os agendamentos passam a constar como cancelados pelo cliente e somem da lista dele.
4. Rode `yarn migration:revert` (se esta for a última migration). Os dias fechados que já passaram são apagados com a tabela.
5. Suba a API antiga.

**Implantação da separação entre clientes e barbeiros** (`AddIsProviderToUsers`):

Antes, qualquer usuário podia receber agendamentos. A migration começa com todos como clientes: até serem promovidos, os barbeiros somem da lista e não veem a agenda. Para saber quem já tem agenda (só leitura, funciona antes e depois da migration):

```sql
SELECT u.name, u.email,
       COUNT(*) FILTER (WHERE a.canceled_at IS NULL AND a.date > now()) AS futuros,
       COUNT(*) AS total,
       MAX(a.date) AS ultimo
FROM users u JOIN appointments a ON a.provider_id = u.id
GROUP BY u.id ORDER BY futuros DESC, u.name;
```

Ter agenda não prova que a pessoa é barbeira. Se alguém com `futuros` maior que zero não for promovido, combine com os clientes: os agendamentos continuam valendo para eles, e ninguém os vê na agenda. Essa pessoa ainda pode cancelá-los, se tiver os ids, e recebe os avisos de cancelamento.

1. Com a API ainda no ar, fale com cada barbeiro: ele redefine a senha por "Esqueci minha senha" ou confirma que criou a conta e consegue entrar (veja [Comando dos barbeiros](#comando-dos-barbeiros)).
2. Pare a API.
3. Com o código novo instalado (e compilado, no servidor), rode `yarn migration:run`.
4. Promova os barbeiros, um a um, e confira com `list`.
5. Suba a API nova.
6. Publique o web. O app não muda.

Não suba a API nova com o banco antigo: ela responde 500 a tudo que envolve usuários, inclusive o login.

Para voltar à versão anterior:

1. Volte o web, que depende do `is_provider` da API nova.
2. Pare a API nova e suba a antiga. Todos voltam a aparecer como barbeiros e a poder receber agendamentos.
3. A coluna pode ficar: a API antiga a ignora, e as promoções continuam gravadas. Se precisar desfazê-la, com a API parada, anote antes o resultado de `list`: `yarn migration:revert` (se esta for a última migration) apaga as promoções.

**Implantação da exclusão de contas** (`AddAccountDeletion`), nesta ordem:

1. Pare a API.
2. Faça um backup. Ele guarda os nomes que o próximo passo tira: também precisa [vencer](#backups-e-contas-excluídas).
3. Rode `yarn migration:run`. Ela tira o nome dos avisos já gravados, sem volta, e apaga os destinados a quem não existe mais.
4. Suba a API nova. O app e o web anteriores continuam funcionando com ela.
5. Publique o web e depois o app.

Não misture as versões da API e do banco, nem deixe instâncias antigas rodando: a API antiga com o banco novo não reconhece as contas excluídas e grava avisos com nome e sem autor, que a exclusão não acha; a API nova com o banco antigo responde 500 a tudo que envolve usuários, inclusive o login.

Para voltar à versão anterior:

1. Volte o app e o web, para ninguém mais excluir a conta. No app já instalado, a exclusão passa a mostrar erro.
2. Pare a API.
3. Se alguma conta foi excluída, `yarn migration:revert` aborta sem alterar nada. Faça um backup e apague-as: `DELETE FROM users WHERE deleted_at IS NOT NULL;`. Os agendamentos ficam, mas deixam de indicar de quem eram.
4. Rode `yarn migration:revert` (se esta for a última migration). Os nomes tirados dos avisos não voltam.
5. Suba a API antiga.

Para usar outro banco (por exemplo, um banco descartável de testes), sobrescreva a variável: `DB_NAME=outro_banco yarn migration:run`.

## Backups e contas excluídas

Restaurar um backup traz de volta as contas excluídas depois dele. A cada exclusão, a API registra no log só o id e a data:

```
Account deleted: 0b9b1c1e-5d0e-4c57-9f0a-3a1d2c4b5e6f 2026-12-24T12:00:00.000Z
```

Guarde esse log fora do servidor, por pelo menos tanto tempo quanto os backups.

1. Pare a API.
2. **Antes de restaurar**, se o banco atual ainda responde, salve a lista das contas excluídas, que é mais completa que o log: `SELECT id, deleted_at FROM users WHERE deleted_at IS NOT NULL;`
3. Restaure e rode `yarn migration:run`.
4. Para cada conta da lista (ou do log, posterior ao backup), rode no `psql`, com o id e a data dela:

```sql
\set id '0b9b1c1e-5d0e-4c57-9f0a-3a1d2c4b5e6f'
\set data '2026-12-24T12:00:00.000Z'
BEGIN;
SELECT avatar FROM users WHERE id = :'id';
DELETE FROM user_tokens WHERE user_id = :'id';
DELETE FROM closed_days WHERE provider_id = :'id';
DELETE FROM notifications WHERE :'id' IN (author_id, recipient_id);
UPDATE appointments SET canceled_at = :'data' WHERE user_id = :'id' AND canceled_at IS NULL AND date > :'data';
UPDATE appointments SET canceled_at = :'data', canceled_by_provider = true, slot_released = true
WHERE provider_id = :'id' AND canceled_at IS NULL AND date > :'data';
UPDATE users SET name = NULL, email = NULL, password = NULL, avatar = NULL, is_provider = false, deleted_at = :'data'
WHERE id = :'id';
COMMIT;
```

O último `UPDATE` responde `UPDATE 1`, ou `UPDATE 0` se a conta foi criada depois do backup: ela não voltou, e não há o que fazer. Apague de `tmp/uploads` a foto que o `SELECT` mostrar. Ninguém é avisado desses cancelamentos de novo.

A exclusão não alcança as cópias fora do banco. Defina um prazo para apagar:

- os backups;
- os logs do Postgres (os erros podem trazer nome e e-mail) e os do proxy (IP);
- os registros do serviço de e-mail (endereço e mensagens enviadas).

## Variáveis de ambiente

| Variável | Descrição | Padrão |
| --- | --- | --- |
| `APP_SECRET` | Segredo do JWT (obrigatória) | - |
| `APP_WEB_URL` / `APP_API_URL` | URLs do front e da API (links de e-mail e avatar). A do front é obrigatória com `MAIL_DRIVER=smtp` | - |
| `APP_TIMEZONE` | Fuso horário do negócio: nome IANA, com a grafia exata (valor inválido impede a API de subir). Veja [Fuso horário](#fuso-horário) | `America/Sao_Paulo` |
| `MAIL_DRIVER` | `ethereal` (teste, nada é entregue) ou `smtp` (envio real). Obrigatória com `NODE_ENV=production` ou com `SMTP_HOST`, `SMTP_USER` ou `SMTP_PASS` preenchida. Veja [E-mail](#e-mail) | `ethereal` |
| `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` | Servidor e credenciais (obrigatórias com `smtp`; a API não sobe sem elas) | - |
| `SMTP_PORT` | `465` usa TLS direto; qualquer outra exige STARTTLS | `587` |
| `MAIL_FROM_EMAIL` / `MAIL_FROM_NAME` | Remetente (o e-mail é obrigatório com `smtp`) | - / `Equipe GoBarber` |
| `DB_HOST` / `DB_PORT` | Postgres | `127.0.0.1` / `5432` |
| `DB_USER` / `DB_PASS` / `DB_NAME` | Credenciais e banco (obrigatórias; a API não sobe sem elas) | - |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASS` | Redis (cache e rate limit) | - / `6379` / vazio |
| `RATE_LIMIT_ENABLED` | `true` ativa o limitador global (5 requisições a cada 5 s por IP) | `false` |
| `TRUST_PROXY_HOPS` | Quantos proxies confiáveis ficam na frente da API (inteiro de 0 a 99; valor inválido impede a API de subir) | `0` |

## E-mail

**Desenvolvimento:** com `MAIL_DRIVER` vazio ou `ethereal`, nada chega ao destinatário. A mensagem vai para uma caixa de teste em ethereal.email, e o log mostra o endereço para vê-la (`Review URL`). Não use em produção: quem lê o log abre o link de redefinição de senha.

**Produção:** use qualquer serviço que ofereça SMTP com usuário e senha.

```
NODE_ENV=production
MAIL_DRIVER=smtp
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=usuario
SMTP_PASS='senha'
MAIL_FROM_EMAIL=nao-responda@example.com
APP_WEB_URL=https://www.example.com
```

- Confirme antes, no serviço escolhido, o domínio ou o endereço de `MAIL_FROM_EMAIL`; sem isso ele costuma recusar o envio ou a mensagem cai no spam.
- Defina `NODE_ENV=production` no servidor: com ela, a API não sobe se `MAIL_DRIVER` for esquecida.
- `APP_WEB_URL` precisa ser o endereço público do web, em https: é ele que vai no link do e-mail. Com `http` fora da rede local, a API sobe com um aviso.
- A conexão é sempre criptografada e o certificado do servidor é validado; não há opção para desligar.
- Ao subir, a API testa a conexão e o login em segundo plano e registra o resultado, o que não garante a entrega. Uma falha não a impede de funcionar.
- Não há nova tentativa automática: se o envio falhar, a resposta continua 204, o log registra só os códigos do erro e o usuário precisa pedir outro link.

## Fuso horário

Dia, hora de abertura, disponibilidade, agenda e texto das notificações usam sempre `APP_TIMEZONE`. A API aplica esse fuso ao próprio processo e a cada conexão com o Postgres, inclusive nas migrations; o `TZ` do servidor, o fuso do banco e um `timezone` em `PGOPTIONS` não interferem.

O nome precisa existir também no Postgres: prefira `Região/Cidade`, porque a imagem `postgres:16` não traz nomes antigos como `EST` ou `US/Pacific` (a API não sobe e registra `invalid value for parameter "TimeZone"`).

- `GET /providers/:id/day-availability` devolve em `date` o instante exato de cada hora (ISO 8601 em UTC). Para agendar, envie esse valor em `POST /appointments`, sem montar a data no fuso do aparelho.
- `GET /appointments/me` devolve em `time` a hora do agendamento ("HH:mm") no fuso do negócio.
- As colunas `created_at` e `updated_at` não guardam o fuso: são gravadas e lidas no fuso do negócio. Se `APP_TIMEZONE` mudar depois, os registros antigos passam a ser lidos com a diferença entre os dois fusos (os agendamentos não: `appointments.date` guarda o instante).
- Um PgBouncer na frente do banco precisa aceitar o parâmetro `options`.

**Ao publicar esta versão:**

1. Publique o web e o app antes da API, como na mudança de [Sessões](#sessões). Sem `date` e `time` na resposta, eles calculam a hora no fuso do aparelho, como antes.
2. Registros antigos não são convertidos: um link de redefinição de senha pedido antes da publicação pode valer até cerca de 5h em vez de 2h.
3. Trocar `APP_TIMEZONE` não exige mexer no Redis: ao reiniciar, a API apaga as agendas em cache. Se voltar a API para uma versão anterior, veja [Redis fora do ar](#redis-fora-do-ar).

## Redis fora do ar

O Redis guarda só cópias (lista de prestadores e agenda do dia) e as contagens do [limite de tentativas](#limite-de-tentativas). Sem ele, a API continua funcionando e lê do banco.

- As primeiras requisições da queda esperam até cerca de 1 s pelo cache; as seguintes, nada. O log registra um aviso quando o cache cai e outro quando volta.
- Uma mudança feita durante a queda não consegue apagar a lista em cache. Por isso, a cada conexão com o Redis (inclusive a primeira depois de subir) e depois de qualquer falha, a API apaga `providers-list:*` e `provider-appointments:*` antes de voltar a usar o cache. As outras chaves não são tocadas.
- Toda lista vale no máximo 1 hora. Depois de uma mudança, a lista afetada só volta a ser gravada após 10 segundos, para não guardar uma leitura anterior à mudança.
- Com várias instâncias da API, se só uma perder o Redis, as outras podem mostrar a lista anterior às mudanças feitas nela até ela reconectar, ou por no máximo 1 hora.
- O limitador global (`RATE_LIMIT_ENABLED=true`) é a exceção: sem o Redis, ele responde 500.
- Os testes do cache com Redis real só rodam com um Redis de testes: `TEST_REDIS_URL=redis://127.0.0.1:6399 yarn test redisCacheContract redisCacheOutage`.

**Ao publicar esta versão, ou ao voltar para uma anterior**, pare a API antiga antes de subir a nova. As versões anteriores gravam as listas sem validade e não respeitam a espera de 10 segundos. Se as duas rodarem juntas, apague `provider-appointments:*` e `providers-list:*` do Redis depois de parar a que sai; ao publicar, reiniciar a API nova tem o mesmo efeito.

## Limite de tentativas

Sempre ligado, independente de `RATE_LIMIT_ENABLED`. Os números ficam em `src/config/attemptLimits.ts`.

| Onde | Conta por | Limite | Bloqueio | Zera ao acertar |
| --- | --- | --- | --- | --- |
| Login | e-mail + IP | 5 falhas em 15 min | 15 min | sim |
| Login | e-mail (qualquer IP) | 50 falhas em 1 h | 15 min | não |
| Login e senha atual | IP | 30 falhas em 15 min | 15 min | não |
| Senha atual (perfil e exclusão da conta) | usuário | 5 falhas em 15 min | 15 min | sim |
| Recuperação de senha | e-mail | 3 pedidos em 1 h | responde 204, mas não envia e-mail | - |
| Recuperação de senha | IP | 10 pedidos em 1 h | até o fim da janela | - |
| Cadastro (`POST /users`) | IP | 20 pedidos em 1 h | até o fim da janela | - |
| Troca de e-mail (`PUT /profile`) | IP | 20 pedidos em 1 h | até o fim da janela | - |
| Agendamento (`POST /appointments`) | cliente | 20 pedidos em 1 h | até o fim da janela | - |

- O bloqueio responde 429 com o cabeçalho `Retry-After` e o corpo `{"status":"error","message":"Too many attempts","retryAfter":<segundos>}`, mesmo com a senha certa. Tentar durante o bloqueio não o prolonga.
- Redefinir ou trocar a senha libera a conta (login em qualquer IP e senha atual); o limite por IP continua valendo.
- Todo pedido de recuperação conta para o IP, inclusive os que já passaram do limite do e-mail.
- No cadastro contam os sucessos e os e-mails repetidos (corpo inválido não conta).
- Na troca de e-mail contam as trocas aceitas e os e-mails repetidos, só depois de a senha atual conferir (senha errada entra nos limites de senha). Mudar nome, senha, foto ou só a caixa do e-mail não conta.
- No agendamento conta só o pedido que chega à gravação: o recusado por dado inválido, prestador que não é barbeiro, horário já ocupado ou dia fechado não conta. Cancelar, liberar um horário e fechar um dia não têm limite, não contam e não devolvem a vaga.
- Os limites do cadastro e da troca de e-mail só reduzem o ritmo: as respostas ainda revelam se o e-mail já existe.
- IPv6 é agrupado por /64. As chaves do Redis (`attempts:*`) expiram sozinhas; as dos limites por IP contêm o IP, e nenhuma contém o e-mail legível.
- Com o Redis fora do ar, a contagem continua na memória de cada processo, com os mesmos números, e um aviso é registrado no máximo uma vez por minuto.
- O teste que compara o script do Redis com a contagem em memória só roda com um Redis de testes: `TEST_REDIS_URL=redis://127.0.0.1:6399 yarn test attemptScript`.

**Ao publicar atrás de um proxy ou balanceador**, defina `TRUST_PROXY_HOPS` com o número exato de proxies. Com `0`, todos os usuários aparecem com o IP do proxy e um bloqueia os outros. Com um número maior que o real, o cliente consegue falsificar o próprio IP. Pelo mesmo motivo, não deixe a porta da API acessível por fora do proxy.

## Sessões

O JWT vale por 1 dia e leva uma marca derivada da senha atual (nunca o hash dela). A cada requisição autenticada a API busca o usuário e compara a marca: se a senha mudou, responde 401 `Invalid JWT token`. Com o banco fora do ar a resposta é 500, e não 401, para os clientes não saírem da conta.

**Ao publicar esta versão:**

1. Publique o web e o app antes da API: as versões antigas não guardam o `token` novo e sairiam da conta ao trocar a senha.
2. Ao subir a API, os tokens já emitidos deixam de valer e todos precisam entrar de novo, uma única vez.

## Notificações (migração do Mongo)

As notificações agora ficam no Postgres. As notificações antigas que estavam no MongoDB **não são migradas** automaticamente.

## Upload de avatar

`PATCH /users/avatar` aceita apenas JPEG, PNG ou WebP, com até 2 MB (400 para tipo inválido, 413 para arquivo grande).

A foto em uso fica em `tmp/uploads`; o envio passa antes por `tmp`. A anterior é apagada na troca, e a última, na exclusão da conta. Podem sobrar arquivos com a imagem de alguém:

- Se apagar a foto falhar, o pedido vale mesmo assim, e o log traz `Failed to delete the avatar file:` com o nome do arquivo: apague-o à mão.
- Se a API cair logo depois de excluir uma conta, a foto fica, os avisos do cancelamento se perdem e a exclusão pode não aparecer no log (`SELECT id, deleted_at FROM users WHERE deleted_at IS NOT NULL;` mostra todas).
- Se ela cair durante um envio, sobra um arquivo em `tmp` ou em `tmp/uploads`. Neste, também sobra se o banco falhar logo depois de o arquivo ser gravado.

Com a API parada, pode apagar os arquivos soltos em `tmp` e os de `tmp/uploads` que não estejam em `SELECT avatar FROM users WHERE avatar IS NOT NULL;`.
