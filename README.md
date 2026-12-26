# E-Theatre

See [DEVELOPMENT.md](DEVELOPMENT.md) for repository cleanup, security, migrations and multi-user testing.

Watch an authorized video together in a public or invite-only room. The host selects a source and controls playback. Everyone can chat, adjust local volume and go fullscreen. Screen sharing is optional.

## Run on Fedora

Use Node 22.12+ and Python 3.13. The default single-process setup uses SQLite and an in-memory Channels layer. It needs no containers or background database services.

```sh
uv venv --python 3.13 .venv
source .venv/bin/activate
uv pip install -r requirements.txt
export SECRET_KEY=$(openssl rand -hex 48)
python backend/manage.py migrate
(cd frontend && npm ci && npm run build)
python backend/manage.py collectstatic --noinput
cd backend
daphne -b 127.0.0.1 -p 8000 e_theatre_project.asgi:application
```

Visit [the lobby](http://127.0.0.1:8000). Keep the same secret across restarts for persistent logins and private links. To use a local environment file, copy .env.example to .env, fill in a new secret, then run `set -a && source .env && set +a` from the repository root before launch. Quote shell values containing special characters. Django reads the process environment. Without a key, development generates one per process. For hot reload, keep Daphne running and use `cd frontend && npm run dev` in a second terminal. Open the Vite URL using the same hostname.

For PostgreSQL and Redis locally, put unique hex values for SECRET_KEY and POSTGRES_PASSWORD in .env. Run `podman-compose up --build` or `docker compose up --build` from the root. Visit the same lobby. Stop with `podman-compose down` or `docker compose down`. A named volume retains PostgreSQL data. Production instructions are in [DEPLOYMENT.md](DEPLOYMENT.md).

## Host a screening

1. Register and create a theatre. Select invite-only to hide it from discovery. A private link grants membership for new arrivals during its 24-hour validity. Existing members retain access after expiry. Treat it as a secret. A removed account cannot rejoin.
2. Enter a direct HTTPS URL ending in .mp4, .webm or .m3u8. Use finite, seekable media with a compatible codec, MIME type and byte-range support. Native HLS support varies by browser. Media loads directly from the source, which sees viewer requests. Use only content you have permission to share. Everyone in the theatre can see the URL. Never include credentials.
3. Copy the invitation. Guests can open it or use Join by link. A browser may ask a viewer to enable playback. Chat retains the most recent 100 messages. Search returns up to 100 recent matches.
4. If configured, choose Share screen, then Choose screen. Guests click Watch screen. Audio support depends on browser, operating system and selected surface. Stop live mode to return to URL playback.
5. End theatre deletes the room and chat. Leaving the page or going offline preserves the room, ownership and last playback state. The host can return from discovery. Guests can explicitly leave.

## Architecture

React Router and Vite use relative API paths. Django serves the SPA, WhiteNoise assets and DRF endpoints under Daphne. Database-backed 24-hour HttpOnly sessions let DRF and Channels authenticate the same browser. The frontend restores identity and obtains a CSRF cookie at /auth/me/. Unsafe requests include the CSRF header, including anonymous login and registration. WebSocket origins are checked against allowed hosts. The consumer rechecks session and membership on messages and deliveries. No bearer token is kept in browser storage. See [Django CSRF guidance](https://docs.djangoproject.com/en/5.2/howto/csrf/).

The server timestamps playback changes. Clients use the server snapshot and local monotonic elapsed time, correcting playing drift above 750 ms. Heartbeats refresh state and presence every 20 seconds. Signed invitations travel in the URL fragment and are submitted to the join endpoint. LiveKit credentials stay on the server, which issues two-minute room grants. Only hosts receive screen publishing rights. Removal requests a server-side media disconnect. Cleanup is best effort if LiveKit is unreachable. Token expiry limits new connections and does not terminate established media sessions.

## Verification

Run from the root in the activated environment. Use disposable local services for tests. Tests create a test database and exercise cache counters.

```sh
(cd backend && python manage.py makemigrations --check --dry-run && python manage.py test)
(cd frontend && npm run lint && npm test && npm run build)
(cd frontend && npx playwright install chromium)
sh frontend/tests/run.sh
```

The two-browser run needs ffmpeg with libvpx, a free port 8019 and Chromium. Set CHROME_BIN to use an installed Chromium executable. The test generates a short video and intercepts only its media request. Daphne, sessions, room APIs and sockets run locally. For optional WebRTC testing run a local LiveKit server bound to 127.0.0.1 with generated test keys, export LIVEKIT_API_KEY, LIVEKIT_API_SECRET and LIVEKIT_URL=ws://127.0.0.1:7880, then run `LIVE_TEST=1 sh frontend/tests/run.sh`. It substitutes a canvas and oscillator for desktop capture. See [PROGRESS.md](PROGRESS.md) for actual results.
