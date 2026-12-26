# E-Theatre real-time stability report

## Scope

The starting working tree was clean. A fetch and fast-forward check confirmed main and origin/main at c3b1bf7. The Render hostname logic, production settings, Django session and CSRF middleware, UI styles and LiveKit implementation were left intact. All test traffic and test accounts were local.

## Findings and changes

### Chat

The original two-browser test passed against local PostgreSQL and Redis. It checked one recipient before reconnecting. It did not establish why a particular hosted session missed messages. The old code depended on a Redis group echo for the sender, cleared the draft before persistence, and only recovered history when a new socket connected. Messages were also invisible while People was selected.

The server now acknowledges the stored row directly to the sending socket and sends it to the other group members, including other tabs of the same account. A browser-generated message UUID is unique per room and author. Retrying the same draft returns the saved row within the retained history. The UI orders and deduplicates rows by database ID, preserves uncertain drafts, displays a pending state and marks unread chat in People. On reconnect, history resolves a lost acknowledgement. The existing 20-second heartbeat compares the last 100 IDs and repairs gaps after a missed event or lost group subscription. Normal delivery is event driven.

An acknowledgement confirms storage. It cannot guarantee that every remote browser displayed the message. A connection outage can delay delivery until the next successful heartbeat or reconnect. The 100-row retention window also bounds retry deduplication.

### Removal and presence

Removal used to delete membership but leave presence cleanup to disconnect. Other clients ignored the removal event. Membership and all of the departing user's room presence records now change in one transaction. The post-commit event closes affected sockets and tells other clients to read fresh, distinct, active members. New presence rows take the room lock and recheck membership. Closing one tab removes only that channel.

### Automatic updates

Metadata changes previously triggered a page reload. Discovery loaded only on search or mount. A room snapshot now includes name, visibility, media and playback. Renaming preserves playback and a source change resets it. An authenticated lobby socket signals changes without carrying room details. Discovery then uses the same permission-filtered API. A reconnect verifies membership via GET before opening another socket and restoring history, presence and state. It does not silently rejoin a room after an explicit leave.

### Settings

Changing routes unmounted the room. Settings now keeps the prior validated internal page mounted, preserving the player, draft, selected panel, socket and search. Back uses browser history for valid Settings transitions and falls back to the lobby on direct entry. Private invite admission stays on the original route through authentication. Successful admission removes the fragment with history replacement. The Settings state contains only the path.

### Playback

The server already enforced host controls. The UI previously sampled a potentially stale React time and a delayed seek could race a play or pause. Controls now read the media element or pending seek, cancel conflicting timers and apply explicit seeks immediately. The host gets the saved playback state directly. Queued broadcasts update server time before delivery. The player pauses on unmount and ignores cancelled play attempts. Volume remains local.

### Ending a theatre

Deletion previously closed sockets with the same code as removal and left guests on an error page. The backend now publishes a closed event after commit using the original room ID and closes sockets with code 4404. The client cancels reconnect timers, unmounts playback and replaces the room route with the dashboard. Other dashboards refresh their filtered lists. A missing room on reconnect or an old invitation also returns to the dashboard.

## Regression coverage

- Django tests cover authentication, CSRF, session expiry, private access, guest command rejection, immediate presence deletion before disconnect, multiple tabs, duplicate submissions and recovery after deliberately discarding group subscriptions.
- Node tests cover elapsed time, pause, duration clamping, history ordering, deduplication and retention.
- Playwright launches separate desktop and mobile-width Chromium processes. It serves a generated WebM fixture and simulates an initial autoplay rejection. The test checks both chat directions, sender attribution and timestamps, a lost acknowledgement, socket reconnect, Settings and browser Back, local volume, playback alignment, host-only controls, metadata changes, two-tab removal, blocked re-entry, active playback shutdown, stale links and discovery in another tab.

## Release procedure

Back up PostgreSQL before deploying. Migration 0004 adds a nullable client ID and a unique constraint to messages. Existing messages are preserved. The current Docker startup applies migrations automatically before Daphne starts. No environment changes or new packages are needed.

From the repository root, publish the reviewed branch when ready.

```sh
git switch fix/realtime-stability
git status --short --branch
git push -u origin fix/realtime-stability
```

Open a pull request into main, wait for CI and merge. If Render auto-deploy is disabled, select Manual Deploy → Deploy latest commit on the existing service. Verify migration 0004 in the logs. Use two separate accounts to repeat the [deployment smoke test](DEPLOYMENT.md#step-9--test-with-two-separate-accounts). Confirm that removing a guest with two tabs changes the host count immediately and ending a second active screening returns both users home.

## Local verification results

| Check | Result |
| --- | --- |
| Django suite, SQLite and in-memory Channels | 8 passed |
| Django suite, temporary PostgreSQL and Redis | 8 passed |
| Frontend unit tests | 4 passed |
| ESLint and Vite production build | Passed. Vite retains the existing optional LiveKit chunk size warning. |
| Two-browser regression, SQLite | Passed |
| Two-browser regression, PostgreSQL and Redis | Passed |
| Migration 0004 and pending migration check | Applied locally, no missing migrations |
| Django deployment checks | Passed with local production-style settings |

The live Render deployment, Neon latency, hosted Key Value, production logs, hosted CI, real device autoplay policies, non-Chromium browsers, load capacity and LiveKit were not tested in this task. No production configuration was changed.
