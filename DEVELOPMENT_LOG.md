# Development log

## 2026-12-01: full build from the master specification
- Inspected the existing repo (registration/login only, SQLite + JWT, React). Kept React, Express and SQLite; replaced the rest.
- Security fixes to the original code: `GET /api/users` leaked every user's phone to any logged-in user (removed); Aadhaar numbers were stored in plaintext and are no longer collected; hard-coded JWT secret fallback removed (sessions are random tokens, hashed at rest); added rate limiting, CSRF protection and server-side validation.
- Built the two separate workflows, policies, audit, notifications outbox, map/analytics APIs, admin, and the React UI.
- Environment notes: `npm install --ignore-scripts` for the backend because better-sqlite3 13 bundles prebuilt binaries and node-gyp downloads can be blocked; `@vitejs/plugin-react` upgraded to `^6` (v4 does not support Vite 8); `leaflet.markercluster` pinned to `^1.5.3` (v2 is a different API without the CSS used here).
- Bugs found by tests: none in the final run after fixing two wrong test expectations (worker drains 20 jobs per pass; under-review records are not citizen-editable).

## Learning notes (interview-ready)
- *Why 404 not 403?* Prevents attackers from learning which ids exist.
- *Why an outbox?* The notification is saved atomically with the change; sending can fail and retry without losing or duplicating anything.
- *Why hash session tokens?* A database leak does not leak usable sessions.
- *Why workflows as data?* One table of allowed transitions drives validation, the UI's action list, analytics groupings and docs.
