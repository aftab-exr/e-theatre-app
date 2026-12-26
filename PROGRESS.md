# E-Theatre progress

Local branch development/watch-party. Updated 26 December 2026. No pushes, hosted deployments, subscriptions or paid services.

## Completed phases

1. Audited instructions, source, configuration, lockfile and Git state. All 34 initial dirty paths differed only by CRLF. Untouched files retain their original line endings. Baseline had incompatible JWT and Channels authentication, inconsistent ASGI entry points, hardcoded credentials, unrestricted room edits, fake tokens, a placeholder player and no meaningful test suite.
2. Unified authentication on Django sessions with CSRF and restoration. Added room permissions, throttles, validation, environment settings, admin, dependency list and migration 0002.
3. Added public search, private invitations, moderation, departures, bounded history, presence, host playback, drift correction and reconnect snapshots.
4. Added scoped LiveKit grants, optional host screen publishing, viewer subscriptions, disconnect handling and a disabled state without credentials.
5. Integrated the responsive React screens, dialogs, dark mode, keyboard focus, toasts, loading states and protected routes. Replaced remaining legacy Axios imports after the initial build failed.
6. Added backend, timeline and two-browser tests. Corrected the WebM fixture to serve byte ranges. Fixed the stale viewer frame after a live host disconnect.
7. Added Docker, Compose, SPA serving, static files, health checks, production settings and CI. A local image check caught a copied SQLite file. Explicit source copies and exclusions fixed the rebuilt image.
8. Reviewed official Render, Neon and LiveKit documentation. Added setup, release, migration, quota, rollback and live verification steps.

## Verification results

- Six Django integration tests passed on SQLite/in-memory Channels and on disposable PostgreSQL/Redis. Covered session expiration, CSRF, registration, login, logout, public and private membership, blocking, creation throttling, media grants, anonymous sockets, invalid events, guest controls, state, history and reconnection.
- Migrations applied. No pending model changes. Deployment checks passed with warnings treated as errors locally and inside the image. Static collection passed.
- npm install/update reported zero known vulnerabilities at the audit date. npm ci completed in the container. ESLint, three timeline assertions and the production build passed. The lazy LiveKit JS chunk exceeds Vite's 500 kB advisory. ESLint 9 is deprecated.
- Two separate Chromium processes passed at 1320×800 and 375×760, including private invitation, play, pause, seek, late join, chat, forced socket reconnect, refresh, layout overflow checks, removal and deletion. Repeated with a local LiveKit server and synthetic canvas/audio tracks. Verified remote video dimensions, audio attachment, track release and removal of the viewer video.
- Podman image build and Compose startup passed. Verified migrations, /health/, SPA deep link and /auth/me/ after allowing for startup. Confirmed the rebuilt image excludes the local DB and venv. CI YAML parsed locally.

## Known limitations and pending verification

- Historical credentials must be rotated by their owner before any deployment. Private invitation links now expire after 24 hours for new admissions. Removed accounts stay blocked.
- LiveKit cleanup depends on service availability. Actual OS picker, system audio, native HLS, autoplay policies, Safari, Firefox and physical phones still need manual checks. Chromium mobile coverage uses viewport emulation.
- No GitHub-hosted CI run or cloud deployment yet. Free infrastructure can sleep or exhaust quotas. No load or independent penetration testing conducted.

## Exact next action

Rotate any previously used Django and database secrets. Review the new local changes against main before publishing. Then follow DEPLOYMENT.md to stage with two real users.

## Development guide and multi-user update

Added DEVELOPMENT.md, ignore rules, 24-hour invitation expiry, join throttling, account revalidation on sockets, shared presence cleanup and migration 0003. No tracked files matched ignore rules. Six Django tests passed on SQLite and on disposable PostgreSQL/Redis, including seven connections for six users. Lint, frontend tests, production build, deployment checks, migration checks and the two-browser URL playback test passed. Larger load tests and a fresh hosted rollout remain pending.
