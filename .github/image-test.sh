#!/usr/bin/env bash
# Testa a imagem de produção contra um Postgres vazio e um Redis limpo, usando as variáveis da API do ambiente.
# IMAGE: imagem a testar; NETWORK: rede em que os contêineres alcançam o banco e o Redis; PREFIX: nome do que é criado.
set -euo pipefail
cd "$(dirname "$0")/.."

image=${IMAGE:-gobarber-api}
network=${NETWORK:-host}
prefix=${PREFIX:-gobarber-image-test}
api=$prefix-api
volume=$prefix-tmp

vars=()
for name in APP_SECRET APP_WEB_URL APP_API_URL APP_TIMEZONE MAIL_DRIVER SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS \
    MAIL_FROM_EMAIL DB_HOST DB_PORT DB_USER DB_PASS DB_NAME REDIS_HOST REDIS_PORT TRUST_PROXY_HOPS RATE_LIMIT_ENABLED; do
    vars+=(-e "$name")
done
run() { docker run --rm -i --network "$network" "${vars[@]}" "$@"; }
fail() { echo "FALHOU: $*" >&2; exit 1; }

cleanup() {
    docker rm -f "$api" >/dev/null 2>&1 || true
    docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

echo '== Conteúdo da imagem'
docker run --rm "$image" sh -ec '
    test "$(id -un)" = node
    for path in src .env tsconfig.json node_modules/typescript node_modules/jest node_modules/ts-node node_modules/eslint; do
        test ! -e "$path" || { echo "Sobrou $path"; exit 1; }
    done
    test -z "$(find dist -name "*.ts" -o -name "*.spec.js")"
    test -f dist/modules/users/views/forgot_password.hbs
    test -w tmp/uploads
    test ! -w dist'

echo '== Sem variáveis'
code=0
output=$(docker run --rm "$image" 2>&1) || code=$?
echo "$output"
test "$code" = 1 || fail "saiu com $code"
for name in APP_SECRET APP_API_URL MAIL_DRIVER SMTP_HOST DB_HOST REDIS_HOST TRUST_PROXY_HOPS; do
    grep -q "$name" <<<"$output" || fail "não citou $name"
done

echo '== Volume sem permissão de escrita'
code=0
output=$(run --mount type=volume,dst=/app/tmp,volume-nocopy "$image" 2>&1) || code=$?
echo "$output"
test "$code" = 1 || fail "saiu com $code"
grep -q 'Cannot write to the upload folder' <<<"$output" || fail 'erro sem explicação'

echo '== Migrations num banco vazio'
run "$image" yarn migration:dist
run "$image" yarn migration:dist:show

echo '== smoke-test.mjs'
run "$image" node --input-type=module < .github/smoke-test.mjs

# Volume vazio (sem a cópia do que há na imagem), do usuário node: a API precisa criar o uploads.
docker volume create "$volume" >/dev/null
docker run --rm -u root --mount "type=volume,src=$volume,dst=/volume,volume-nocopy" "$image" chown node:node /volume

start() {
    docker run -d --name "$api" --network "$network" "${vars[@]}" \
        --mount "type=volume,src=$volume,dst=/app/tmp,volume-nocopy" "$image" >/dev/null
    for _ in $(seq 60); do
        status=$(docker inspect -f '{{.State.Health.Status}}' "$api")
        test "$status" = healthy && echo 'healthy' && return
        sleep 1
    done
    docker logs "$api"
    fail "o contêiner ficou $status"
}
stop() {
    docker stop "$api" >/dev/null
    docker logs "$api"
    code=$(docker inspect -f '{{.State.ExitCode}}' "$api")
    echo "docker stop: código $code"
    test "$code" = 0 || fail 'o encerramento não foi limpo'
    docker rm "$api" >/dev/null
}

echo '== Envio de foto com o volume vazio'
start
# A conta é a criada pelo smoke-test.
photo=$(docker exec -i "$api" node --input-type=module <<'JS'
const url = `http://127.0.0.1:${process.env.PORT || 3333}`;
const session = await fetch(`${url}/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ci@example.com', password: 'senha-do-ci' }),
});
const { token } = await session.json();
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const form = new FormData();
form.append('avatar', new Blob([Buffer.from(png, 'base64')], { type: 'image/png' }), 'photo.png');
const response = await fetch(`${url}/users/avatar`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
});
const body = await response.json();
if (response.status !== 200) throw new Error(`${response.status} ${JSON.stringify(body)}`);
console.log(new URL(body.avatar_url).pathname);
JS
)
served() {
    docker exec "$api" node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3333) + process.argv[1]).then(r => {
        console.log(process.argv[1], r.status, r.headers.get('content-type'));
        process.exit(r.ok ? 0 : 1);
    })" "$photo"
}
served
stop

echo '== Foto continua no contêiner novo'
start
served
stop
echo 'Imagem aprovada'
