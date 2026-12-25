# Nenhum segredo aqui: as variáveis da API vão só na hora de rodar o contêiner.
FROM node:22-slim AS base
WORKDIR /app
COPY package.json yarn.lock ./

FROM base AS build
RUN yarn install --frozen-lockfile && yarn cache clean
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN yarn build

FROM base AS production-deps
# Sem tirar as devDependencies, o yarn 1 mantém ts-node e typescript, por serem peer opcional do typeorm.
RUN node -e "const f='package.json',p=require('./'+f);delete p.devDependencies;require('fs').writeFileSync(f,JSON.stringify(p))" \
    && yarn install --frozen-lockfile --production && yarn cache clean

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json ./
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# O código fica do root, só leitura para a API; um volume novo em tmp herda o dono daqui.
RUN mkdir -p tmp/uploads && chown -R node:node tmp
USER node
EXPOSE 3333
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3333) + '/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Sem yarn nem shell no meio: o node é o processo 1 e recebe o SIGTERM.
CMD ["node", "dist/shared/infra/http/server.js"]
