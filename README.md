# Recuperação de senha

**RF**

- O usuário deve poder recuperar sua senha informando o e-mail.
- O usuário deve receber um email com instruções de recuperação de senha;
- O usuário deve poder resetar sua senha.

**RNF**

- Utilizar MailTrap para testar envios em ambiente de dev.
- Utilizar Amazon SES para envios em produção.
- O envio de e-mails deve acontecer em segundo plano (background job).

**RN**

- O link enviado por e-mail para resetar senha, deve expirar em 2h;
- Os links já enviados deixam de valer quando o usuário troca seu e-mail ou sua senha;
- O usuário precisa confirmar a nova senha ao resetar sua senha;

# Atualização do perfil


**RF**

- O usuário deve poder atualizar seu nome, e-mail e senha;

**RN**

- O usuário não pode alterar seu e-mail para um e-mail já utilizado.
- E-mails não diferenciam maiúsculas de minúsculas (são gravados em minúsculas) no cadastro, no login, na recuperação de senha e no perfil; mudar só a caixa do próprio e-mail não exige a senha.
- Para alterar seu e-mail, o usuário deve informar sua senha atual.
- Para atualizar sua senha, o usuário deve atualizar sua senha antiga.
- Para atualizar sua senha, o usuário precisa confirmar a nova senha.


# Painel do prestador

**RF**

- O usuário deve poder listar seus agendamentos em um dia específicos.
- O pestador deve receber uma notificação sempre que houver um novo agendamento.
- O prestador deve poder listar todas as notificações não lidas.

**RNF**

- Os agendamentos do prestador no dia devem ser armazenados em cache.
- As notificações do prestador devem ser armazenadas no Postgres (tabela `notifications`).
- As notificações do prestador devem ser enviadas em tempo-real utilizando Socket.io.

**RN**

- A notificação deve ter um status de lida ou não lida para que o prestador possa controlar.
- A agenda do prestador mostra apenas nome e foto dos clientes, sem e-mail nem outros dados pessoais.

# Agendamento de serviço

**RF**

- O usuário deve poder listar todos os prestadores de serviço cadastrados.
- O usuário deve poder listar todos os dias de um mês com pelo menos um horário disponível de um prestador.
- O usuário deve poder listar horários disponíveis em um dia específico de um prestador.
- O usuário deve poder realizar um novo agendamento com um prestador.

**RNF**

- A listagem de prestadores deve ser armazenada em cache.

**RN**

- Cada agendamento deve durar 1h exatamente.
- Os agendamentos devem estar disponíveis entre 8h às 18h (Primeiro às 8h, último às 17h).
- O usuário não pode agendar em um horário já ocupado.
- O usuário não pode agendar em um horário que já passou.
- O usuário não pode agendar serviço consigo mesmo.
- A listagem de prestadores mostra apenas nome e foto, sem e-mail nem outros dados pessoais.

# Como rodar (desenvolvimento)

1. Suba os serviços: `docker compose up -d` (Postgres 16 e Redis 7, publicados em 127.0.0.1).
2. Copie `.env.example` para `.env` e preencha `APP_SECRET`. A conexão com o banco usa `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS` e `DB_NAME` (use `127.0.0.1`, não `localhost`).
3. Instale as dependências: `yarn`.
4. Rode as migrations: `yarn migration:run`.
5. Suba a API: `yarn dev:server` (ou `yarn build && yarn start`).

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

Para usar outro banco (por exemplo, um banco descartável de testes), sobrescreva a variável: `DB_NAME=outro_banco yarn migration:run`.

## Variáveis de ambiente

| Variável | Descrição | Padrão |
| --- | --- | --- |
| `APP_SECRET` | Segredo do JWT (obrigatória) | - |
| `APP_WEB_URL` / `APP_API_URL` | URLs do front e da API (links de e-mail e avatar) | - |
| `DB_HOST` / `DB_PORT` | Postgres | `127.0.0.1` / `5432` |
| `DB_USER` / `DB_PASS` / `DB_NAME` | Credenciais e banco (obrigatórias; a API não sobe sem elas) | - |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASS` | Redis (cache e rate limit) | - / `6379` / vazio |
| `RATE_LIMIT_ENABLED` | `true` ativa o limitador global (5 requisições a cada 5 s por IP) | `false` |

## Notificações (migração do Mongo)

As notificações agora ficam no Postgres. As notificações antigas que estavam no MongoDB **não são migradas** automaticamente.

## Upload de avatar

`PATCH /users/avatar` aceita apenas JPEG, PNG ou WebP, com até 2 MB (400 para tipo inválido, 413 para arquivo grande).
