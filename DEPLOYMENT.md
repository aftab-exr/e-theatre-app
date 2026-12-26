# Deploy E-Theatre to Render

**Goal** — one public HTTPS address for React, Django and WebSockets. Neon stores the accounts, rooms and chat. Render Key Value connects WebSocket clients. LiveKit is optional. You can complete the first deployment with a browser and one local command to generate a secret.

Use the free setup for a hobby site or staging. [Render advises against Free instances for production workloads](https://render.com/docs/free). Choose only **Free** or **Build**. Stop if a provider requires a paid upgrade. Review [free plan limits](#free-plan-limits) before signing up.

## Step 1 — Confirm the GitHub version

1. Sign in to [GitHub](https://github.com/login) or [create an account](https://github.com/signup). You need access to the repository you will deploy.
2. Open [E-Theatre on GitHub](https://github.com/aftab-exr/e-theatre-app). Select **main**. Confirm the root contains `Dockerfile`, `requirements.txt`, `backend/` and `frontend/`.
3. For the latest invitation and presence changes, check that `backend/rooms/migrations/0003_alter_presence_seen_message_chat_room_recent.py` is present. If it is missing, publish the local changes first. Render can only see commits on GitHub. From the repository root, with your reviewed changes committed on the feature branch, run

   ```sh
   git status --short --branch
   git push -u origin development/security-and-presence
   ```

   On GitHub choose **Pull requests → New pull request**. Set base to `main` and compare to `development/security-and-presence`. Review the files, create the pull request, wait for **E-Theatre checks** to pass and merge. Skip this step if the changes are already on main.
4. Open [Actions](https://github.com/aftab-exr/e-theatre-app/actions). Check that the latest main commit passed. Record its short commit ID so you can verify what Render deployed.
5. Rotate any previously exposed credentials at their providers. Older commits contain a Django key and database credentials. Never reuse them. Keep secrets out of GitHub, screenshots and frontend variables.

## Step 2 — Create the accounts and choose a region

1. Open the [Render dashboard](https://dashboard.render.com/). Sign up with GitHub or email, verify your account and select a free personal workspace.
2. Open the [Neon console](https://console.neon.tech/). Sign up and choose Free. Enable two-factor authentication wherever available.
3. Pick a Render region close to your viewers. Use **the same Render region and workspace** for the web service and Key Value. Choose a nearby Neon region.
4. Have a password manager ready. You will collect three private values in the next steps.

## Step 3 — Create PostgreSQL in Neon

1. Select **New project**. Enter `e-theatre`, choose PostgreSQL 17 if offered, select the nearby region and create the project.
2. Open **Connect**. Select the intended branch, database and owner role. Use a dedicated database. Leave the database name as Neon created it.
3. Switch **Connection pooling** off for this single-service setup. Choose the connection string format. Copy the complete URI starting with `postgresql://`, including everything after the question mark. Preserve the TLS options.
4. Save it privately under **DATABASE_URL**. If the dialog displays a command such as `psql '…'`, copy only the URI inside the quotes.

**Checkpoint** — you have one Neon connection string. There is no need to create tables manually. See [Neon connection instructions](https://neon.com/docs/connect/connect-from-any-app).

## Step 4 — Create Redis-compatible storage in Render

1. In Render select **New → Key Value**. Name it `e-theatre-cache`.
2. Pick the region from step 2 and select **Free**. Leave external access disabled. Enable internal authentication if offered.
3. Choose **Create Key Value** and wait for it to become available.
4. Open its connection details and copy the **Internal URL** including any credentials. Save it as **REDIS_URL**. Preserve the supplied `redis://` or `rediss://` scheme.

**Checkpoint** — you now have two different connection strings. The [internal Key Value URL](https://render.com/docs/key-value) works from Render services in that workspace and region. Do not substitute localhost or use it from your laptop.

## Step 5 — Generate the Django secret

Open a private terminal on Fedora and run

```sh
openssl rand -hex 48
```

Save the entire 96-character output as **SECRET_KEY**. Keep it stable across redeploys. Changing it signs users out and invalidates private invitations. Use different secrets for local development and public hosting.

## Step 6 — Create one Docker web service

1. In Render choose **New → Web Service → Git Provider**. Connect GitHub and authorize access to the E-Theatre repository only.
2. Select `aftab-exr/e-theatre-app` or your fork. Choose **Connect**.
3. Fill in the form below. Keep it open for step 7.

| Render field | What to enter |
| --- | --- |
| Name | A unique name such as `e-theatre-yourname` |
| Region | Same region as Key Value |
| Branch | `main` |
| Language / Runtime | Docker |
| Root Directory | Leave empty to use the repository root |
| Dockerfile Path | `./Dockerfile` |
| Docker Build Context Directory | Repository root (`.`) |
| Docker Command / Pre-Deploy Command | Leave both empty |
| Instance Type | Free |
| Health Check Path | `/health/` including the trailing slash |
| Auto-Deploy | Off for manual releases |
| Persistent disk | None |

The [Dockerfile](Dockerfile) builds React, installs Python dependencies and collects static files. You do not need a second service for Vite, a static site, a custom build command or a public Redis port. See [Render Docker configuration](https://render.com/docs/docker).

## Step 7 — Enter the environment variables

Under **Environment Variables**, add each name and value separately. Paste raw values without shell quotes, backticks or an `export` prefix.

| Name | Value |
| --- | --- |
| `PRODUCTION` | `1` |
| `DEBUG` | `0` |
| `SECRET_KEY` | Output from step 5 |
| `DATABASE_URL` | Complete Neon URI from step 3 |
| `REDIS_URL` | Internal Key Value URL from step 4 |
| `ALLOWED_HOSTS` | Render hostname only, for example `e-theatre-yourname.onrender.com` |
| `NUM_PROXIES` | Start with `0`. Review the proxy guidance below if different users share login limits. |

Use the hostname shown by Render. If the final address is still unknown, start with the name from step 6 followed by `.onrender.com` and correct it in step 8. Exclude `https://`, ports, paths, spaces and wildcards. Leave `PORT` to Render. Skip `POSTGRES_PASSWORD`, which is for local Compose. Leave all three LiveKit variables unset during the first deployment.

## Step 8 — Deploy and verify migrations

1. Select **Create Web Service** or **Deploy Web Service**. Open the service **Events** and **Logs**. Verify the Git commit matches step 1.
2. Check the assigned URL at the top of the service page. If Render added a suffix, open **Environment → Edit**, correct `ALLOWED_HOSTS`, then choose **Save and deploy**. [Save only](https://render.com/docs/configure-environment-variables) waits for a later deploy.
3. Wait for the Docker build. Each startup runs `python manage.py migrate --noinput` and then Daphne on [Render’s assigned port](https://render.com/docs/web-services#port-binding). A failed migration stops startup. On a fresh database expect lines like

   ```text
   Applying rooms.0003_alter_presence_seen_message_chat_room_recent... OK
   Listening on TCP address 0.0.0.0:...
   ```

   On later deploys, `No migrations to apply` is normal. Do not run migrations from your laptop against the hosted database.
4. Wait for **Live**. Open the following paths in a private browser window using your actual hostname.

| URL path | Expected result |
| --- | --- |
| `/health/` | HTTP 200 with `{"status":"ok"}` |
| `/auth/me/` | JSON with `{"user":null}` before login |
| `/` | E-Theatre landing page |
| `/login` | Login form that still appears after refresh |

[Render health checks](https://render.com/docs/health-checks) confirm HTTP availability. Step 9 tests the database and real-time features.

## Step 9 — Test with two separate accounts

1. Open the HTTPS site in a normal browser and a private window or another device. Register account A and account B with different usernames and emails. Refresh both, log out of B and sign back in.
2. As A, create a public theatre. As B, search for it, join, send a chat message and leave. End the room as A.
3. As A, create an invite-only theatre. Enter a direct, seekable HTTPS MP4 or WebM URL you have permission to share. Both browsers must be able to open the source. Use a media file URL instead of a streaming service page.
4. As B, confirm the private room is absent from discovery and the bare room URL does not grant access. As A, press **Play → Copy invite**. Send B the entire link including the part after `#`. On the version containing migration 0003, newly issued private invitations last 24 hours. Links created before the expiry update need to be copied again. Existing members retain access.
5. As B, open the link and enable playback if prompted. Confirm both names appear in **People**. Verify late joining, pause, seeking and chat. Only A should control shared playback. Adjust B’s volume and check A’s volume is unchanged.
6. Disconnect B briefly, reconnect and refresh. Verify state and history return. [Render replaces WebSocket connections during deploys](https://render.com/docs/websocket). The app retries with backoff up to 20 seconds.
7. Confirm the screen-sharing disabled message when LiveKit is unset. If you want screen sharing, complete step 10 before ending this test.
8. As A, remove B from **People**. Confirm B cannot reuse the invitation. End the theatre and verify its URL no longer opens the room.

## Step 10 — Optional LiveKit screen sharing

1. Create a [LiveKit Cloud](https://cloud.livekit.io/) account and choose **Build**. Create one project. Skip this entire step to keep URL playback only.
2. In project settings copy the WebSocket project URL. Open **Keys**, create an API key pair and save the secret when displayed.
3. In the Render **web service** open **Environment → Edit**. Add three variables.

| Name | Source |
| --- | --- |
| `LIVEKIT_URL` | Project URL beginning with `wss://` |
| `LIVEKIT_API_KEY` | API key |
| `LIVEKIT_API_SECRET` | Matching private secret |

4. Select **Save and deploy**. Wait for **Live** and reopen the theatre. Django issues [room-scoped tokens](https://docs.livekit.io/frontends/build/authentication/). Never put these secrets in React.
5. On a supported desktop browser, A selects **Share screen → Choose screen**. Cancel once, retry and choose a permitted tab with audio enabled. B selects **Watch screen**. Confirm picture and supported sound. Stop sharing and check the browser capture indicator disappears. [Audio and capture support vary by browser](https://docs.livekit.io/home/client/tracks/screenshare/).
6. To disable live mode, remove all three values and redeploy.

## Step 11 — Troubleshoot and update

| Symptom | What to check |
| --- | --- |
| First visit takes about a minute | Wait for the free instance to wake, then refresh. |
| HTTP 400 or invalid host | Copy the exact assigned hostname into ALLOWED_HOSTS and redeploy. |
| Build cannot find package.json or manage.py | Restore the repository root, Docker runtime and `./Dockerfile`. |
| Migration or database connection failure | Recopy the complete Neon URI, confirm TLS options and database role permissions, then redeploy. |
| Chat disconnects or WebSocket fails | Check the internal Redis URL, region, workspace and service availability. Confirm the browser uses WSS on the same hostname. |
| CSRF rejection | Use one HTTPS hostname, refresh to renew cookies and check proxy headers. Keep CSRF protection enabled. |
| Several users receive HTTP 429 | Wait for the throttle window. Verify the trusted proxy chain before changing NUM_PROXIES. Set it to 1 only when a single trusted proxy supplies the client address as the last forwarded entry. |
| Video fails but chat works | Open the source on both devices. Check codecs, byte ranges and native HLS support. |
| Site still shows old code | Compare the deployed commit with GitHub main. Choose **Manual Deploy → Deploy latest commit** after CI passes. |

For each update, back up the database, review pending migrations, deploy the verified commit and repeat steps 8 and 9. For a custom domain, configure DNS and HTTPS in Render, then add the verified hostname to ALLOWED_HOSTS separated by a comma without spaces. Preserve the original Render hostname. Keep Django behind a trusted TLS proxy that preserves Host, overwrites X-Forwarded-Proto and forwards WebSocket upgrades. Production enables secure cookies and one-year HSTS including subdomains.

## Free plan limits

Reviewed 26 December 2026. Confirm the plan shown in each console before creating anything. Stay on Free or Build, leave payment methods off the test workspace and decline upgrades. If signup requires billing or no free capacity is offered, stop and use local Compose. Free quotas can change.

| Service | Relevant limits and consequences |
| --- | --- |
| [Render Free Web Service](https://render.com/docs/free) | 750 instance hours per workspace per calendar month. Sleeps after 15 minutes without inbound traffic, including WebSocket messages. Wake-up takes about a minute. Active room heartbeats count as traffic. Local files disappear on restart or deployment. |
| [Render Free Key Value](https://render.com/docs/free#free-key-value) | One per workspace. Memory only. Restarts clear channel groups and rate counters. Durable state belongs in Neon. |
| [Neon Free](https://neon.com/pricing) | 100 CU-hours monthly, 1 GB storage and 5 GB egress per project. Idle compute may need to wake. Monitor compute and data transfer, particularly with many viewers. |
| [LiveKit Cloud Build](https://docs.livekit.io/home/cloud/quotas-and-limits/) | 100 concurrent participants, 5,000 WebRTC participant minutes and 50 GB downstream allowance. Free projects share limits. Two users connected for an hour consume 120 participant minutes. Requests can fail at the cap. |

Render also meters builds and outbound bandwidth. Check Billing → Monthly Included Usage. With a payment method, excess usage can incur charges. Without one, bandwidth exhaustion suspends free services and pipeline exhaustion blocks builds for the rest of the month. Avoid unattended pings, duplicate services and automatic deploys on every push. LiveKit and media hosting have separate budgets. URL video traffic goes directly from the source to each viewer. Use an authorized source whose cost and limits you understand.

## Releases and recovery

For staging, use local Compose or a separate isolated project and database. One free Key Value per workspace limits parallel environments. Never share production session secrets, Redis or databases with staging. For production use an always-on deployment with managed backups and monitoring. Run `python backend/manage.py check --deploy --fail-level WARNING` with the target environment loaded. Back up before releases, review migrations and prefer backward-compatible changes. With multiple replicas, run migrations once as a release task and start replicas directly with Daphne. Periodically run `python backend/manage.py clearsessions` from a trusted environment using the same database. Create an admin with `python backend/manage.py createsuperuser` only if needed.

If a deployment fails, inspect build and migration logs, check provider quotas and restore the previous compatible image or commit. Rolling back code does not undo schema changes. Restore a tested backup to a separate database and validate it before switching DATABASE_URL if schema recovery is required. Delete unused test resources in their dashboards when finished.
