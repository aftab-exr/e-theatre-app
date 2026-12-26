#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
export DATABASE_URL="sqlite:///$tmp/party.sqlite3"
unset REDIS_URL
if [ "${LIVE_TEST:-}" != 1 ]; then unset LIVEKIT_URL; fi
cd ../backend
python manage.py migrate --noinput >/dev/null
python manage.py collectstatic --noinput >/dev/null
daphne -b 127.0.0.1 -p 8019 e_theatre_project.asgi:application &
server=$!
trap 'kill "$server"' EXIT
cd ../frontend
npm run e2e
