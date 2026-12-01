# Architecture

## Components
- `backend/` Express 5 + SQLite (better-sqlite3), CommonJS. `frontend/` React 19 + Vite + TypeScript SPA.
- The browser talks only to `/api/*` (Vite proxies in dev; Express serves the built app in single-port mode).

## Backend layers (`backend/src`)
| Layer | Folder | Responsibility |
|---|---|---|
| Config | `config/` | One validated place for environment settings |
| Routes | `routes/` | HTTP only: parse, call a service, send JSON |
| Validators | `validators/` | zod schemas for every untrusted input |
| Services | `services/` | Business rules, workflow transitions, analytics, notifications |
| Policies | `policies/access.js` | Every authorization decision (roles, scope, ownership) |
| Repositories | `repositories/` | All SQL |
| Middleware | `middleware/` | Sessions, CSRF, rate limits, logging (redacted), error handling |
| Jobs | `services/notifications.js` | Background outbox worker |
| DB | `db/` | Migrations (`migrations/*.sql`), reference seed |

Issues and facility requests share the same *plumbing* (`recordService`, `records` repository) but each has its own tables, status history, workflow definition (`services/workflows.js`) and route mount. They are never merged into one generic table.

## Request flow (example: officer verifies an issue)
`POST /api/issues/12/transitions` → helmet/CORS → cookie → `sessionLoader` (hash token → session → user) → `csrfProtection` (Origin + `X-CSRF-Token`) → rate limiter → route → `parse(transitionSchema)` → `recordService.transition` → one DB transaction: load record **in scope** (404 otherwise) → check `workflows.js` transition, actor kind and reason → update row, write history, audit log, queue notification → commit → JSON.

## Data model (see `db/migrations/001_init.sql`)
`departments`, `localities`, `categories` (parent_id = sub-category), `users`, `sessions` (stores SHA-256 of the cookie token), `issues`, `facility_requests`, `issue_status_history`, `facility_request_status_history`, `assignments`, `updates` (public/internal), `attachments` (metadata; files on disk under random names), `notifications`, `notification_jobs` (outbox), `audit_logs`. Timestamps are UTC ISO strings. FK enforcement is on; filters are indexed.

## Role boundaries
- **Citizen**: own records only; can provide requested info, reopen with a reason, confirm resolution, upload evidence.
- **Officer**: records of their own department: review, assign, update, decide, upload completion evidence.
- **Department admin**: officer powers plus managing officers of the same department and department metrics.
- **Super admin**: platform-wide, plus users, categories, audit log, notification jobs.
Out-of-scope records return **404**, so ids cannot be probed.

## Privacy rules for the map
Public view = only publicly visible statuses (issues: verified→closed incl. reopened; facilities: approved→closed). Markers carry no contact data, no private address text (landmark + locality only), no internal notes, coordinates rounded to ~11 m, images only if flagged public. Same rules apply to every endpoint (no separate "map" bypass).

## Caching and jobs
- Analytics and public map summary use a TTL cache invalidated on every write (`lib/cache.js`). Single-process only; replace with Redis if scaled out.
- Notifications are written to an outbox in the same transaction as the change; a worker delivers them with retries/back-off and an idempotency key.
