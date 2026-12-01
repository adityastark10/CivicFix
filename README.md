# CivicFix

A civic engagement and municipal accountability platform (prototype). Residents can

1. **Report an Issue**: something that exists is damaged, unsafe, overflowing, blocked or neglected; and
2. **Request a Facility**: a public facility or improvement is missing.

These are **separate domains with separate workflows, tables and histories**. Municipal staff use role-based workspaces to review, assign, update and measure work. A privacy-aware **interactive city map** and **insights dashboard** are built on the same persisted records.

> Status: working prototype. No real municipal integrations, credentials or data are included. Records marked **Sample** come from `npm run seed:demo` and are demonstration data only.

## Features

- Citizen accounts (phone + password; no national-ID numbers are collected), server-side sessions in HTTP-only cookies, CSRF protection.
- Roles: **citizen**, **officer**, **department administrator**, **super administrator**. Authorization is enforced on the server in one place (`backend/src/policies/access.js`); the UI only mirrors it.
- Issue workflow: Submitted → Under review → Verified/assigned → In progress → Resolved → Closed (+ Needs information, Rejected, Duplicate, Reopened).
- Facility workflow: Submitted → Under review → Approved / Rejected / Deferred → Scheduled → In progress → Implemented → Closed. Approval does **not** mean funded or scheduled.
- Every status change records who, when, why and visibility (`public` / `internal`). Internal notes never reach citizens.
- Config-driven categories and sub-categories (database data, editable by super admins).
- Photo evidence (JPEG/PNG/WebP verified by file content, private unless the reporter or staff opt in to public display).
- Interactive map (Leaflet + OpenStreetMap): category icons, status glyphs (not colour alone), clustering, legend, filters, synchronized list, popups, manual-location fallback, address search with graceful failure.
- Insights: separately defined metrics for issues and facility requests, overdue work, resolution times, workload by department/officer. Definitions are returned by the API and shown in the UI.
- Background notification worker (outbox pattern, retries with back-off, idempotent delivery, admin retry).
- Audit log for role changes, assignments, status changes and administrative actions.

## Quick start

Requires Node.js 20+ (22 recommended).

```bash
# 1. Backend API (port 3001)
cd backend
npm install --ignore-scripts      # better-sqlite3 ships prebuilt binaries
cp .env.example .env              # optional; defaults work for local use
npm run migrate                   # creates data/civicfix.sqlite + reference data
npm run seed:demo                 # OPTIONAL: clearly-labelled sample data + demo logins
npm run dev

# 2. Frontend (port 5173, proxies /api to the backend)
cd ../frontend
npm install
npm run dev
```

Open http://localhost:5173. For a single-port run: `cd frontend && npm run build`, then `cd ../backend && npm start` and open http://localhost:3001 (the API serves the built app).

### Demo logins (local demo only, after `npm run seed:demo`)

| Role | Phone | Password |
|---|---|---|
| Citizen | 9000000001 | Demo@12345 |
| Officer (Roads) | 9100000001 | Demo@12345 |
| Department admin (Roads) | 9100000090 | Demo@12345 |
| Super admin | 9100000099 | Demo@12345 |

`seed:demo` refuses to run when `NODE_ENV=production`. For a real deployment create your administrator with
`ADMIN_PASSWORD='…' npm run create-admin -- --phone 10digits --name "Full Name"`.

## Scripts (backend)

`npm start` · `npm run dev` · `npm test` · `npm run migrate` · `npm run seed` · `npm run seed:demo` · `npm run create-admin`

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): layers, request flow, data model, role boundaries
- [API_DOCUMENTATION.md](API_DOCUMENTATION.md): endpoints, auth, errors
- [TESTING.md](TESTING.md): test commands and coverage
- [PROJECT_TRACKER.md](PROJECT_TRACKER.md): milestone status and acceptance evidence
- [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md): what was built, decisions, bugs
- [docs/decisions/](docs/decisions): architecture decision records

## Known limitations

- SQLite, single-process: fine for a pilot/demo; move to PostgreSQL (the SQL is isolated in `repositories/`) for multi-instance production.
- The notification channel only logs; email/SMS providers are not integrated.
- OpenStreetMap public tiles and Nominatim are for light, prototype use. Check their usage policies and use a commercial/self-hosted provider before scaling. Set a real contact in `GEOCODER_USER_AGENT`.
- Locality centres are approximate and are not official ward boundaries.
- No community voting, AI classification or real municipal integrations (not MVP requirements).
- The React UI was type-checked and production-built but has no automated browser (end-to-end) tests yet.

## Licence

MIT, see [LICENSE](LICENSE).
