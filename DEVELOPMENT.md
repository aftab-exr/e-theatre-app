# E-Theatre development and operations

Use this guide from the repository root. [README](README.md) covers everyday use. [DEPLOYMENT](DEPLOYMENT.md) covers Render, Neon and optional LiveKit. [PROGRESS](PROGRESS.md) records test results and open work.

## What to do now

1. **Rotate exposed credentials first.** Older commits on GitHub contain database credentials and a Django signing key. If those values were ever used, follow the incident checklist below before accepting real users.
2. **Apply migration 0003.** It indexes recent chat and presence cleanup. The local database has been migrated. Every existing staging or production database needs the migration too.
3. **Review the invitation change.** Existing members retain access. Old private links no longer admit new members. Have hosts click **Copy invite** again. Fresh links grant access for 24 hours.
4. Run the local checks below, then publish a reviewed branch. Confirm CI passes and test two independent accounts on staging before opening registration to a larger group.
5. Measure capacity on isolated infrastructure. Six users were exercised together in an integration test. There is no measured production ceiling.

## 1. Protect credentials and user data

### If a secret appeared in Git

1. Identify the provider and affected environments. Revoke exposed API keys at the provider. Reset any reused database role password, update DATABASE_URL in the server environment and restart the service. Revoke old database sessions if necessary. Check provider access logs for unexpected activity.
2. Generate a fresh signing key with `openssl rand -hex 48` in a private terminal. Save it directly in your hosting secret settings. Use the same value across replicas of one environment and separate values for staging and production. Remove compromised keys from any fallback list. Expect users to sign in again and hosts to issue fresh invitations.
3. Verify the previous credentials are rejected, Django connects, and a newly created session survives a restart. Never paste secrets into issues, CI logs, chat or screenshots.
4. Removing a tracked file affects the next commit. Older commits, forks, tags, pull requests and clones may still contain sensitive content. A clean snapshot branch does not erase other refs. If removal from history is necessary, coordinate a maintenance window with collaborators, inventory every affected branch and tag, follow [GitHub's sensitive-data removal procedure](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository), and arrange fresh clones. Do not rewrite shared history as part of ordinary cleanup.

### Production safeguards

- Keep PRODUCTION=1, DEBUG=0 and exact ALLOWED_HOSTS. Terminate TLS at a trusted proxy that overwrites X-Forwarded-Proto, preserves Host and forwards WebSocket upgrades. Keep Daphne inaccessible directly. Review [Django's deployment checklist](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/).
- Use same-origin HTTPS/WSS. Keep Django CSRF middleware and session cookies enabled. `GET /auth/me/` sets the CSRF cookie. Unsafe requests use X-CSRFToken. Session lifetime is 24 hours. Socket events and deliveries revalidate the session, account and membership.
- Keep PostgreSQL and Redis private. Use provider TLS settings for remote connections. Never expose database ports to the public internet. Use a separate database role and Redis instance for testing. Back up PostgreSQL and rehearse a restore before risky migrations.
- Treat private invitations as transferable secrets. Expiry controls admission. To remove an existing member, use **People → Remove** while they are online. Closing the theatre deletes its chat. A per-room link revocation control and offline member management are still future work.
- Never put a credential in a VITE_ variable. The browser can inspect the compiled bundle and media URLs. Media providers see viewer requests. Share only authorized direct URLs. Avoid logging request bodies, session cookies, invitation fragments, signed media links or LiveKit tokens.
- Protect GitHub and provider accounts with MFA. Limit admin accounts. Review repository access and enable available secret scanning, push protection and dependency alerts. Keep Actions permissions minimal.

## 2. Clean GitHub without deleting your local files

At review time `git ls-files -ci --exclude-standard` returned no paths. The current tracked tree contains source, migrations, configuration, tests, documentation and icons. There was no generated directory to untrack. Repeat this audit on each branch you intend to clean.

```sh
git status --short --branch
git ls-files -ci --exclude-standard
git status --ignored --short
git check-ignore -v --no-index backend/db.sqlite3 frontend/dist/index.html .env
git ls-files -- .env .env.example backend/db.sqlite3 frontend/dist frontend/node_modules
```

The first command shows changes. The second finds already tracked files covered by ignore rules. The third includes local ignored files, which can safely stay on disk. The fourth explains which rule applies. In the last command only `.env.example` should normally appear.

| Keep in Git | Keep local or regenerate |
| --- | --- |
| .env.example with blank secrets, .gitignore, .dockerignore | .env, .env.local, private keys, credentials |
| requirements.txt, package.json, package-lock.json | .venv, backend/venv, node_modules |
| Django migrations including 0001 through 0003, models and package initializers | SQLite databases, WAL files, database backups, Python caches |
| frontend/src, public icons, index.html and Vite configuration | frontend/dist, staticfiles, test-results, Playwright reports, coverage and HAR files |
| Dockerfile, compose.yaml, CI workflow, tests and guides | Logs, local service volumes, editor caches |

### Example for a future accidentally tracked file

Start a cleanup branch from an up-to-date main with a clean working tree. Save any unrelated work separately first.

```sh
git switch main
git pull --ff-only origin main
git switch -c maintenance/repository-cleanup
```

Add a narrow pattern to the root .gitignore before untracking. For example, a new local export directory at repository root can use `/local-exports/`. Include a matching .dockerignore rule if it might enter a container build. Existing rules already cover the examples below. Run only the lines for paths actually listed by Git.

```sh
git ls-files -- backend/db.sqlite3 frontend/dist
git rm --cached -- backend/db.sqlite3
git rm -r --cached -- frontend/dist
git add -- .gitignore .dockerignore
git diff --cached --name-status
git diff --cached --check
git ls-files -ci --exclude-standard
```

`--cached` keeps your working copy. Git records a deletion for the repository. Teammates should back up any needed local copies before pulling the deletion. To undo an accidental staged removal before committing, run `git restore --staged -- path/to/file`. If the preview contains unrelated changes, stop and correct the staging area. Avoid clearing the entire Git index.

```sh
git commit -m "Stop tracking generated files"
git push -u origin maintenance/repository-cleanup
```

Open a pull request targeting main. After checks pass and the PR merges, inspect the main branch on GitHub. If the audit is empty, skip this example. See [GitHub's ignore guide](https://docs.github.com/en/get-started/git-basics/ignoring-files).

For genuinely obsolete source, search references with `git grep`, remove it on a separate branch with `git rm -- path/to/file`, and run all checks. Do not ignore source to hide modifications. Empty Django modules are small and can participate in automatic imports. Leave them alone unless you verify removal. Review old GitHub branches separately. The clean snapshot has unrelated history, so compare file trees and confirm collaborators no longer need it before deleting any remote ref.

## 3. Run the application on Fedora

Use Python 3.13, uv, Node 22.12+ and npm. Use one server for regular development on an 8 GB laptop.

```sh
uv venv --python 3.13 .venv
source .venv/bin/activate
uv pip install -r requirements.txt
umask 077
if [ ! -e .env ]; then
  sed "s/^SECRET_KEY=.*/SECRET_KEY=$(openssl rand -hex 48)/;s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" .env.example > .env
fi
```

Review .env before loading it. Only source your own trusted shell-compatible file. Keep PRODUCTION=0 and leave DATABASE_URL, REDIS_URL and LIVEKIT_URL empty for lightweight local testing. Keep the generated SECRET_KEY stable. An existing .env is preserved.

```sh
set -a
source .env
set +a
python backend/manage.py migrate --plan
python backend/manage.py migrate
python backend/manage.py check
(cd frontend && npm ci && npm run build)
python backend/manage.py collectstatic --noinput
(cd backend && daphne -b 127.0.0.1 -p 8000 e_theatre_project.asgi:application)
```

Open [the local lobby](http://127.0.0.1:8000). For UI work run `cd frontend && npm run dev` in another terminal. Open the Vite address. Its proxy forwards /api, /auth and /ws to Daphne. Use one hostname consistently. Mixing localhost and 127.0.0.1 splits cookies.

For production-like local testing, stop the previous server and run `podman-compose up --build` or `docker compose up --build`. Compose uses PostgreSQL, Redis and the built application. Check `curl -fsS http://127.0.0.1:8000/health/` after migrations finish. Stop with `podman-compose down` or `docker compose down`. Avoid the volume deletion flag if the database matters.

## 4. Where to make changes

| Concern | Files |
| --- | --- |
| Sessions, registration, CSRF | backend/users/api/, frontend/src/context/, frontend/src/api.js |
| Production configuration, static routes, socket origins | backend/e_theatre_project/settings.py, urls.py, routing.py and asgi.py |
| Discovery, admission, removal and media grants | backend/rooms/api/views.py and serializers.py |
| State, presence, chat, rate limits | backend/rooms/models.py and consumers.py |
| Reconnect, video drift, screen sharing | frontend/src/pages/RoomPage.jsx, components/Player.jsx, components/Live.jsx and sync.js |
| Browser tests and CI | frontend/tests/, backend/rooms/tests.py, backend/users/tests.py and .github/workflows/ci.yml |

For model changes, run `python backend/manage.py makemigrations rooms`, inspect the generated operations, run `migrate --plan`, apply the migration and commit the migration alongside its model change. Avoid editing migrations already applied to shared databases.

## 5. Verify a release

Use a fresh shell with a disposable database and cache. The backend suite creates a test database, and throttle tests write cache keys. Never reuse production credentials. Run from the root.

```sh
source .venv/bin/activate
unset DATABASE_URL REDIS_URL LIVEKIT_URL LIVEKIT_API_KEY LIVEKIT_API_SECRET
export PRODUCTION=0
(cd backend && python manage.py makemigrations --check --dry-run && python manage.py test)
(cd frontend && npm ci && npm run lint && npm test && npm run build)
(cd frontend && npx playwright install chromium)
sh frontend/tests/run.sh
```

The browser test requires ffmpeg with libvpx and free port 8019. It starts an isolated Daphne process, creates two accounts in separate Chromium processes, serves a generated seekable WebM fixture and tests private admission, playback, chat, reconnect, refresh, removal and mobile overflow. For optional WebRTC testing see the [README](README.md#verification).

Repeat the backend tests with a disposable PostgreSQL database and Redis by exporting their URLs before running `cd backend && python manage.py test` in a subshell. The database test role needs permission to create a test database. The CI workflow runs this configuration. With the target staging environment loaded separately, run `python backend/manage.py check --deploy --fail-level WARNING`. Check the built image and an actual HTTPS login. A passing deployment check alone cannot verify your proxy or cloud settings.

Before merging, inspect `git diff --check`, `git status --short`, and `git diff --cached --name-status`. Stage only the intended paths. Use a review branch, wait for CI and follow [the deployment guide](DEPLOYMENT.md). Never commit .env or force-push routine changes.

## 6. Support several users reliably

### How the service behaves

- PostgreSQL stores accounts, sessions, room roles, playback timestamps, presence and recent chat. Redis distributes events between ASGI processes and shares throttle counters. SQLite and in-memory Channels are for a single local process. See [Channels layer guidance](https://channels.readthedocs.io/en/stable/topics/channel_layers.html).
- Each tab has a socket. Presence counts distinct users. The browser sends a heartbeat every 20 seconds. Entries older than 65 seconds are hidden. A shared cache key limits stale-row sweeps to roughly once per minute. Abrupt disconnects can briefly leave stale names.
- The server checks the authenticated user and room membership on incoming events and outgoing deliveries. Only the host can send playback commands. Playback uses saved position and elapsed time. Reconnect restores state and the last 100 messages. Host disconnection preserves ownership.
- Authentication is limited to 12 requests per minute per throttle identity, creation to 10, joining to 30 and media grants to 20. Copying a private link currently calls join. Chat allows eight messages per ten-second window per user, with a 500-character limit. The socket event ceiling is 60 events per ten seconds per user across tabs. Rate limits reduce abuse but do not replace edge protection.
- Only LiveKit transports screen-sharing media. URL playback downloads directly from the source. Watch provider bandwidth and participant-minute budgets separately.

### Staging exercise before increasing traffic

1. Use isolated test accounts and authorized test content. Start with one host and two viewers. Open a second tab for a viewer. Confirm three unique names, then close the extra tab and confirm the viewer remains online.
2. Create another private room. Confirm no chat, names or playback changes cross rooms. Try an expired link with a new user, remove a guest, and verify rejoining fails. Log out in another tab and confirm socket access ends on the next message or heartbeat.
3. Repeat at 5, 10 and 20 simultaneous viewers only where resource budgets permit. Hold each step for five minutes. Record actual connections, time to join, chat delivery, playback drift, reconnects, CPU, memory, PostgreSQL connection usage and Redis memory. Repeat with several small rooms. These are test stages, not capacity guarantees.
4. Suggested initial targets on a warm service are 95% of chat messages delivered within one second, playback within one second after settling, no cross-room leakage and no unexpected disconnects. Stop increasing load on errors, sustained resource saturation or quota pressure. Record the last stable level and keep headroom.
5. Test recovery after a staging restart. Confirm users can reconnect, chat history remains and the host can still seek. Test on a physical phone and a second network. Record codecs, browser versions and any autoplay prompts.

### What to improve next

| Symptom | First check | Next change if measurements justify it |
| --- | --- | --- |
| Everyone receives 429 errors | Confirm the proxy chain and client address used by DRF. | Configure NUM_PROXIES only for verified trusted hops. Add edge rate limits for login and socket handshakes. |
| Slow chat in crowded rooms | Measure database queries per delivery and Redis queue delays. | Reduce repeated authorization reads only with reliable invalidation on logout, expiry and removal. Keep authorization tests. |
| Discovery misses older rooms | Search by name. Results are capped at 100. | Add paginated discovery and a separate list of hosted rooms. |
| CPU or memory pressure | Compare idle sockets with active chat and join bursts. | Limit room sizes based on measured capacity, add reconnect jitter and distribute Daphne workers where supported. |
| Video stalls while chat works | Check byte ranges, codecs, native HLS and the source network. | Use a compatible authorized source. Keep Django out of the media path. |
| Viewers on different workers cannot communicate | Check matching Redis URL, signing key and database. | Use shared Redis and PostgreSQL, preserve WebSocket upgrades and run migrations once before scaling out. |
| Session tables grow | Check expired session counts. | Schedule `python backend/manage.py clearsessions` daily in the correct environment. Define a room-retention policy before deleting user data. |

## 7. Release and recovery checklist

- [ ] Known exposed credentials rotated, provider logs reviewed and account MFA enabled.
- [ ] No ignored files tracked. No private files in the container. CI and migration checks pass.
- [ ] Backups restored in a separate environment. Migration plan and rollback path reviewed.
- [ ] Staging validates HTTPS/WSS, two accounts, multiple tabs, private links, chat isolation, reconnect and kick.
- [ ] Resource usage and free-tier limits reviewed. Real devices and optional capture tested.
- [ ] Record the release commit and migration version. If a release fails, stop rollout, review redacted logs and restore a compatible application version. A code rollback does not undo a database migration.
