#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
unset QA_LIVE
if [ -n "${BASE_URL:-}" ]; then
    exec ./node_modules/.bin/playwright test "$@"
fi
if [ -x ../.venv/bin/python ]; then
    PATH="$(cd .. && pwd)/.venv/bin:$PATH"
    export PATH
fi
tmp=$(mktemp -d)
server=
cleanup() {
    if [ -n "$server" ]; then
        kill "$server" 2>/dev/null || true
        wait "$server" || true
    fi
    rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
export PRODUCTION=0 DEBUG=0
unset DATABASE_URL REDIS_URL SECRET_KEY
export DATABASE_URL="sqlite:///$tmp/party.sqlite3"
if [ -n "${QA_DATABASE_URL:-}" ]; then
    export DATABASE_URL="$QA_DATABASE_URL" REDIS_URL="${QA_REDIS_URL:?Set an isolated Redis URL}"
fi
if [ "${LIVE_TEST:-}" != 1 ]; then unset LIVEKIT_URL LIVEKIT_API_KEY LIVEKIT_API_SECRET; fi
if [ "${QA_BUILT:-0}" != 1 ]; then npm run build; fi
port=$(python -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
export BASE_URL="http://127.0.0.1:$port"
cd ../backend
python manage.py migrate --noinput >/dev/null
python manage.py collectstatic --noinput >/dev/null
daphne -b 127.0.0.1 -p "$port" e_theatre_project.asgi:application >"$tmp/daphne.log" 2>&1 &
server=$!
for attempt in $(seq 1 60); do
    kill -0 "$server" || exit 1
    if curl -fs "$BASE_URL/health/" >/dev/null; then break; fi
    sleep .25
done
curl -fsS "$BASE_URL/health/" >/dev/null
cd ../frontend
./node_modules/.bin/playwright test "$@"
