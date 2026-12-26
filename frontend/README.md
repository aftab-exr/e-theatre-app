# E-Theatre frontend

Follow the [repository setup](../README.md) to start Django first. Run `npm ci` and `npm run dev` here for hot reload. Vite forwards /auth, /api and /ws to Daphne on port 8000. Production uses `npm run build` and serves dist from Django. Run `npm run lint`, `npm test` and `sh tests/run.sh` with the backend virtual environment active.
