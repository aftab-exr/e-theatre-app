# E-Theatre QA · 26 December 2026

## Host presence after removal with LiveKit

Baseline `9d6f552` on main. Release branch `fix/removal-presence`. **Production remains unverified.** The supplied Render report in `frontend/playwright-report-livekit/` recorded 2/3 passes. Screen sharing passed before the private test failed on People (1) following a successful 204. Public discovery and the landing scenario passed.

### Failure and correction

The host ignored the successful removal response and waited for a Channels snapshot. Deleting the participant's presence rows also meant their later socket disconnects had no rows left to delete and usually produced no additional presence broadcast. A missed snapshot could therefore leave the count wrong until the 20-second heartbeat. The production trace does not establish exactly where that notification was missed. LiveKit cleanup runs after database commit and can delay HTTP completion.

The local pre-change test withheld the first one-person snapshot and reproduced the unchanged People (1) assertion failure after 204. The corrected test also holds back the recovery snapshot, checks the count and row removal, then replays the older two-person frame before and after recovery. The list now drops only a confirmed block, filters blocked IDs for that room and rejects older sequence numbers on each socket. Counts come from the rendered list. One authorized refresh follows successful moderation. The heartbeat interval is unchanged.

After commit, the server sends directly to every recorded guest channel as well as the room group. Regression tests discard the Redis subscriptions for two guest tabs and the host, check both closes and request fresh host presence. Token issuance takes the room lock and rechecks membership. The browser verifies denial of new media access after removal. A cleanup timeout leaves membership revoked and signals the host tab to disconnect its publisher. The timeout response is unit tested. A real provider outage was not induced.

The backend requests an [explicit LiveKit Cloud revocation cutoff](https://docs.livekit.io/intro/basics/rooms-participants-tracks/participants/#removeparticipant-revoke-token-ts) for permanent blocks. The Python API dependency minimum is now 1.2.3 for the required protocol field. During local testing the guest sometimes disconnected before the service call. A service not-found result is idempotent. [Cloud token revocation differs from self-hosted behavior](https://docs.livekit.io/frontends/reference/tokens-grants/#token-revocation). Local testing covered the outgoing cutoff, actual service calls, browser screen capture using generated tracks and new-token denial. It cannot prove Cloud rejects a previously issued token.

### Local verification

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Node unit cases | 5 | 0 | 0 |
| Django on SQLite | 13 | 0 | 0 |
| Django on PostgreSQL with Valkey | 13 | 0 | 0 |
| Chromium, SQLite without LiveKit | 6 | 0 | 0 |
| Chromium, SQLite with local LiveKit | 6 | 0 | 0 |
| Chromium, PostgreSQL and Valkey with local LiveKit | 6 | 0 | 0 |
| Total | 49 | 0 | 0 |

These 49 final executions cover 24 distinct test cases. Earlier failure reproductions and targeted reruns are excluded. HTML reports are in `frontend/playwright-report/`, `frontend/playwright-report-lk-local/` and `frontend/playwright-report-pg-livekit/` respectively.

One headless Chromium worker ran the browser suites. The production build, ESLint, Ruff on the four edited Python files, migration drift and Django deployment checks passed. Rootless Podman built the Dockerfile and verified the SDK field and deployment checks inside the image. The Vite build retained the optional LiveKit chunk size warning. No migration or environment changes are needed.

The first local media connection needed loopback WebRTC candidates. The disposable Podman server used test-only credentials and loopback networking. No production secrets, service settings or deployment architecture changed. Test reports under `frontend/` include `playwright-report-removal-repro` for the original failure, `playwright-report-removal-target` for the isolated correction and `playwright-report-lk-local` for the local media run. Authenticated network traces remain disabled.

After CI and Render deployment of the verified revision, run the following in frontend. Require all three scenarios to pass before closing the incident.

```sh
LIVE_TEST=1 QA_REPORT=playwright-report-livekit npm run e2e:live
npm run test:report -- playwright-report-livekit
```

---

## Earlier discovery checkpoint

## Discovery after End Theatre · local release candidate

Baseline `1cbd3ef` on main. Changes are on `fix/discovery-after-end`. **Render verification is pending.** The latest supplied Render HTML report showed 2 of 3 passing. Private screening with removal and landing/navigation passed. Public discovery still showed one ended theatre after 15 seconds. An isolated live rerun passed in 20.7 seconds on unchanged code, consistent with an intermittent failure.

### Diagnosis and regression

The host endpoint deletes the row in a transaction and publishes room closure and lobby invalidation after commit. Discovery uses a fresh permission-filtered query. Previously a dashboard missing one update could retain the old list indefinitely, even on a healthy connection. Its heartbeat renewed group membership without reconciling dropped changes. All refreshes also depended on a search debounce timer.

The local reproduction suppressed exactly one lobby change on one tab. The original zero-count assertion failed with one ticket visible. The API had already returned 204 for deletion and an empty search result. A second dashboard received the change. This demonstrates a missed-event failure mode. No network trace from the original Render failure was available to establish the exact production trigger.

The fix signals same-origin tabs on confirmed room closure. Every tab obtains results from its own authenticated API. No invitation, room data or credentials are broadcast. The lobby now checks an opaque change marker on its existing 45-second heartbeat. A missing group event triggers a refresh on that heartbeat. No periodic room-list HTTP polling was added. Dashboard events bypass the typing delay, and reconnecting or returning to a visible dashboard revalidates discovery. The API prohibits shared caching. Superseded requests are aborted and late responses ignored.

The unchanged zero-count assertion passed with the dropped notification. A second tab with BroadcastChannel disabled checked independent WebSocket delivery. The backend regression verifies row deletion, denied rejoin, empty discovery and a single recovery notification after a deliberately lost group event. A browser regression delivers an obsolete result after a newer empty list and checks recovery after a socket restart.

### Final local results

All 35 executions passed with zero failures or skips. The 20 distinct tests comprise 5 frontend unit cases plus 9 Django and 6 Playwright cases each run on SQLite and on PostgreSQL 18 with Valkey 9. ESLint, the production build and migration drift check passed. These totals exclude the pre-change reproduction and isolated reruns.

### Evidence

Local Playwright HTML directories under `frontend/` include `playwright-report-isolated` for the pre-change live rerun, `playwright-report-repro` for the controlled failure and screenshots, `playwright-report-target` for the corrected isolated test, `playwright-report` for SQLite and `playwright-report-pg` for PostgreSQL. Run `npm run test:report` from frontend. No authenticated traces were recorded.

After deployment, run `QA_REPORT=playwright-report-deployed npm run e2e:live` from frontend and confirm all three production scenarios. The earlier report below is historical.

---

## Previous QA checkpoint

Started from GitHub main at `21ac44c`, including Render hostname change `c3b1bf7`. Tested implementation `2216ccb9d6563edd71cdc58e2d9fc1f5969fc487`. The production run used the already deployed site at https://e-theatre-app.onrender.com/ with frontend asset `index-D9CEccuX.js`. The site exposes no verified backend SHA.

Fedora 45 KDE, Python 3.13.18 virtual environment, Node 22.23.4, npm 10.9.9, FFmpeg 9.0.3, Playwright 1.66.1 and headless Chromium 161. One worker ran independent desktop host and mobile guest sessions. Media was a generated WebM served by browser request interception. Authentication, Django, WebSockets and persistence used the target servers. Tests exercised forced autoplay rejection, local volume, fullscreen and playback drift. External media hosting, physical mobile devices, LiveKit and load testing were outside this run.

## Results

| Suite | Total | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Node unit cases | 5 | 5 | 0 | 0 |
| Django with SQLite | 8 | 8 | 0 | 0 |
| Django with PostgreSQL and Valkey | 8 | 8 | 0 | 0 |
| Chromium with SQLite | 5 | 5 | 0 | 0 |
| Chromium with PostgreSQL and Valkey | 5 | 5 | 0 | 0 |
| Render before release | 3 | 2 | 1 | 0 |
| Total | 34 | 33 | 1 | 0 |

Counts include each local database configuration once and the last production attempt per scenario. The 31 local passes represent 18 distinct cases. Earlier harness runs are excluded. Two injected session and discovery fault scenarios run locally only. The live private failure stopped later assertions in that case. Post-release testing is pending.

ESLint, npm test, direct Node case execution, Vite production build, migrations, migration drift checks and Django deployment checks passed. The Render simulation passed with RENDER=true and RENDER_EXTERNAL_HOSTNAME. Omitting the Render flag and explicit hosts correctly failed closed. Rootless Podman built the Dockerfile and passed an isolated image deployment check. Docker Engine itself was not tested. Vite warned about the existing optional LiveKit chunk size.

## Findings

- Render passed registration, session persistence, login rejection and recovery, logout, anonymous route protection, private invitation access, two-way chat, sender and time, lost acknowledgement recovery, host permissions, Settings restoration, late join, playback controls and metadata updates before the private scenario timed out waiting for a removal notification. The production host count and both removed tabs were not verified at that point. Separate public discovery, leave, rejoin, end, socket closure and stale URL checks passed. Dedicated test accounts were retained for reuse. Cleanup is restricted to rooms this run created.
- Removal relied on a WebSocket close code. The client now also handles a targeted removal frame before closure. The new test checks the HTTP result, host count, both tabs, socket closure, notification, blocked invitation and invalidation after ending. The precise production failure remains unconfirmed pending redeployment.
- Joining a private theatre lacked a lobby update. A first successful join now schedules an update after commit. Existing members reconnect without causing repeated broadcasts. A second dashboard tab verifies discovery.
- Local logs showed a discovery 403 after logout. A stale request could reload a new route. Discovery now cancels in-flight requests on unmount or query change. The initial live navigation check had reached anonymous landing and a separate protected navigation reached login. The harness now isolates those assertions and checks logout after reload. A second harness issue involved a preserved profile redirect and an obsolete chat username pattern. The sender assertion now matches the actual generated identity.
- Malformed successful session responses could leave the loading screen indefinitely. They now offer Retry. Search now respects the API limit of 80 characters.
- The first PostgreSQL Django run failed in test_sync when a Redis channel lock crossed test event loops. Socket tests now recreate the same configured layer for each loop.

## Running the checks

From frontend with the project virtual environment available, run the following commands.

```sh
npm ci  # only for a clean install
npx playwright install --only-shell chromium
npm run lint
npm test
npm run e2e
npm run test:report
```

Default browser tests start temporary SQLite and Daphne. Set BASE_URL to an existing loopback server to skip startup. For PostgreSQL and Redis, leave BASE_URL unset and supply QA_DATABASE_URL and QA_REDIS_URL pointing to disposable local services. This mode runs migrations and creates test accounts. Never supply production databases. CHROME_BIN optionally selects an installed compatible browser.

Run `QA_REPORT=playwright-report-live npm run e2e:live` after Render reports the verified release live. Only the approved Render origin is accepted. Local live runs reuse accounts under ignored .secrets with restricted file permissions. Do not share this directory. Manual GitHub Actions runs require a random QA_SEED repository secret of at least 32 characters. Select E-Theatre checks on main and enable live after deployment. Automatic pushes and pull requests use local services only.

## Evidence and release

- Run `npm run test:report` in frontend for the latest default HTML report. This run's other reports are in `frontend/playwright-report-pg/`, `frontend/playwright-report-live/` and `frontend/playwright-report-live-public/`. Pass a directory after `npm run test:report --` to view it. Landing screenshots are attached in the HTML and under the corresponding `data/*.png`.
- Failed local tests retain screenshots and video under `frontend/test-results/<case>/`. Anonymous local UI failures also retain `trace.zip` there. Successful runs replace previous raw output. No final local failure traces are expected. Authenticated traces are disabled to keep cookies, invite links and request bodies out of archives. Production recordings are disabled. The public landing screenshot and local HTML results are available. Live CI uploads only a sanitized JSON summary.
- The Actions workflow parses locally. The hosted runner and deployment gate still need verification on GitHub. Set Render auto-deploy to wait for checks or use manual deployment. Publish the QA branch, review the pull request, then merge after the checks pass. Select the merged main commit for Render deployment. The Docker startup command applies migrations before Daphne. Verify /health/ and run the manual live workflow once. Avoid simultaneous runs with the same QA accounts.
- Review the private removal result before marking the incident resolved. No production database, Redis console or Render service logs were accessed. The deployment was tested through the browser.
