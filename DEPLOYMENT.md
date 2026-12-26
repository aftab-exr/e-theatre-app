# Deploy E-Theatre on a free budget

Use this setup for a hobby site or staging. Render [advises against Free instances for production workloads](https://render.com/docs/free). The same image supports an always-on ASGI service behind a trusted HTTPS proxy. No cloud resources are created by this repository.

## Budget and limits

Reviewed 26 December 2026. Confirm the plan shown in each console before creating anything. Stay on Free or Build, leave payment methods off the test workspace and decline upgrades. If signup requires billing or no free capacity is offered, stop and use local Compose. Free quotas can change.

| Service | Relevant limits and consequences |
| --- | --- |
| [Render Free Web Service](https://render.com/docs/free) | 750 instance hours per workspace per calendar month. Sleeps after 15 minutes without inbound traffic, including WebSocket messages. Wake-up takes about a minute. Active room heartbeats count as traffic. Local files disappear on restart or deployment. |
| [Render Free Key Value](https://render.com/docs/free#free-key-value) | One per workspace. Memory only. Restarts clear channel groups and rate counters. Durable state belongs in Neon. |
| [Neon Free](https://neon.com/pricing) | 100 CU-hours monthly, 1 GB storage and 5 GB egress per project. Idle compute may need to wake. Monitor compute and data transfer, particularly with many viewers. |
| [LiveKit Cloud Build](https://docs.livekit.io/home/cloud/quotas-and-limits/) | 100 concurrent participants, 5,000 WebRTC participant minutes and 50 GB downstream allowance. Free projects share limits. Two users connected for an hour consume 120 participant minutes. Requests can fail at the cap. |

Render also meters builds and outbound bandwidth. Check Billing → Monthly Included Usage. With a payment method, excess usage can incur charges. Without one, bandwidth exhaustion suspends free services and pipeline exhaustion blocks builds for the rest of the month. Avoid unattended pings, duplicate services and automatic deploys on every push. LiveKit and media hosting have separate budgets. URL video traffic goes directly from the source to each viewer. Use an authorized source whose cost and limits you understand.

## 1. Prepare a release

1. Sign up at [GitHub](https://github.com/signup), [Neon](https://console.neon.tech/) and [Render](https://dashboard.render.com/) with email or an available identity provider. Verify email addresses and enable two-factor authentication. Choose free personal workspaces.
2. Rotate any previously committed secrets and database passwords at their providers. Old revisions can still contain them. Review the local branch, run the [README checks](README.md#verification) and inspect `git status`. Exclude .env, database files and private keys.
3. When ready to publish, push the verified branch to a repository you control, for example with `git push -u origin development/watch-party`. Wait for the E-Theatre checks workflow to pass. Select this branch in Render or merge it through a reviewed pull request and select the merged branch. Do not deploy an older main branch.

## 2. Create durable PostgreSQL storage

1. In Neon choose New project, Free, a supported PostgreSQL version such as 17 and the region closest to your intended Render region. Choose a project name and create it.
2. Open **Connect**. Select the correct branch, database and a role with permission to create tables. For this single service turn off connection pooling so migrations use a direct connection. Copy the full PostgreSQL URI including its TLS parameters. See [Neon connection details](https://neon.com/docs/connect/connect-from-any-app).
3. Store this value privately as DATABASE_URL. Use a dedicated database. An existing deployment should have a verified backup before applying migrations. Never point the test suite at the production database.

## 3. Create the Redis-compatible channel layer

In the Render dashboard choose **New → Key Value**. Pick the Free instance, same workspace and region as the upcoming web service. Leave external access disabled. Enable internal authentication if available. Once ready, copy the internal URL with any required credentials as REDIS_URL. Render documents [internal network requirements](https://render.com/docs/key-value). A local address such as localhost would point to the web container itself.

## 4. Configure the web service

1. Choose **New → Web Service**, connect GitHub and grant access only to the intended repository. Select the release branch, Docker runtime, the same region as Key Value and the **Free** instance. Choose a unique name. Leave the root directory at repository root and use ./Dockerfile. Leave Docker Command and pre-deploy command empty. Set the health check path to /health/. Choose manual deploys to control build usage. See [Render Docker setup](https://render.com/docs/docker).
2. Add the following server environment variables before the first deploy. Never prefix credentials with VITE_. Generate a fresh SECRET_KEY locally using `openssl rand -hex 48`.

| Variable | Value |
| --- | --- |
| PRODUCTION | 1 |
| DEBUG | 0 |
| SECRET_KEY | Generated value. Keep stable across deployments. Rotation invalidates sessions and signed invitations. |
| ALLOWED_HOSTS | Exact assigned hostname such as cinema-example.onrender.com, without scheme, path or spaces. Update if Render adds a suffix. Add verified custom hosts separated by commas. Never use a wildcard. |
| DATABASE_URL | Full TLS connection URI from Neon |
| REDIS_URL | Render internal connection URI |
| NUM_PROXIES | Default 0 uses the direct peer for anonymous throttling. Use 1 only if the trusted edge sets or appends the real client address as the last forwarded entry. Verify your proxy chain to avoid shared limits. |
| LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET | Leave all three unset unless using step 5. |

3. Create the web service. The multi-stage build runs npm ci and Vite, installs Python dependencies and collects static files. Every startup runs `python manage.py migrate --noinput` before binding Daphne to [0.0.0.0 and Render's PORT](https://render.com/docs/web-services#port-binding). A migration failure prevents startup. Check logs for the rooms migrations and listening port. No persistent disk or separate frontend is required.
4. Use the assigned HTTPS URL. Confirm /health/ returns JSON with status ok and /auth/me/ returns a null user before login. Health checks confirm the HTTP process. Registration and joining exercise the backing services. A 400 often means ALLOWED_HOSTS differs from the assigned hostname. Correct the environment and restart. Do not turn on DEBUG.
5. Keep the app behind a proxy that terminates TLS, preserves Host, overwrites X-Forwarded-Proto and forwards WebSocket upgrades. Production trusts that header, sets Secure cookies and sends one-year HSTS including subdomains. Use a dedicated HTTPS hostname. Do not expose Daphne directly to untrusted clients.

## 5. Optional screen sharing

Create a [LiveKit Cloud](https://cloud.livekit.io/) account, choose the free Build plan and create a project. Open project settings, copy its wss:// project URL and create an API key pair under Keys. Save the secret when shown. Put the three values in Render environment settings and redeploy. Keep them out of the frontend, repository and build logs. Each member requests a [room-scoped access token](https://docs.livekit.io/frontends/build/authentication/) from Django. Remove the three values to disable this feature. The URL player remains available.

## 6. Verify two independent users

1. Open the site in separate browser profiles. Register two distinct accounts. Refresh both. Verify login persists, log out of one, then log in again.
2. Create a public room as A. Search for it as B, join, send chat and leave. End the room as A. Create an invite-only room with an authorized, seekable HTTPS WebM or MP4. Confirm B cannot find it in discovery or join with only the bare room URL.
3. Start playback as A. Copy the full private invitation including its fragment to B. Confirm late playback alignment, both names in People, two-way chat, pause and seek. B should only have local media controls. Test narrow and wide windows.
4. Briefly disconnect B's network, then reconnect. Confirm the online indicator, playback and history recover. Refresh. Render [replaces WebSocket connections during deploys](https://render.com/docs/websocket). The app backs off to 20 seconds and restores the latest state. After a cold start allow about a minute, then refresh if the initial request failed.
5. Without LiveKit, verify the disabled message. With LiveKit, choose Share screen and Choose screen as A. Try cancelling, then share a permitted browser tab with audio enabled. Choose Watch screen as B. Confirm picture and supported sound, stop from the browser indicator and verify capture ends. See [screen sharing support](https://docs.livekit.io/home/client/tracks/screenshare/).
6. Remove B and check the original link no longer grants that account access. End the theatre. Confirm the URL no longer works. Check usage dashboards and logs without exposing tokens.

## Releases and recovery

For staging, use local Compose or a separate isolated project and database. One free Key Value per workspace limits parallel environments. Never share production session secrets, Redis or databases with staging. For production use an always-on deployment with managed backups and monitoring. Run `python backend/manage.py check --deploy --fail-level WARNING` with the target environment loaded. Back up before releases, review migrations and prefer backward-compatible changes. With multiple replicas, run migrations once as a release task and start replicas directly with Daphne. Periodically run `python backend/manage.py clearsessions` from a trusted environment using the same database. Create an admin with `python backend/manage.py createsuperuser` only if needed.

If a deployment fails, inspect build and migration logs, check provider quotas and restore the previous compatible image or commit. Rolling back code does not undo schema changes. Restore a tested backup to a separate database and validate it before switching DATABASE_URL if schema recovery is required. Delete unused test resources in their dashboards when finished.
