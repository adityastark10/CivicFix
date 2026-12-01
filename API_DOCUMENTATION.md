# API

Base path `/api`. JSON in/out. Session cookie `cf_sid` (HTTP-only, SameSite=Lax; `Secure` in production). After login/register the response includes `csrfToken`; send it as `X-CSRF-Token` on every non-GET request. Unsafe requests with an `Origin` header outside `CORS_ORIGINS` are rejected.

**Errors:** `{ "message": "...", "fieldErrors": { "field": "message" } }`. Statuses: 400 malformed, 401 not signed in, 403 forbidden, 404 not found *or not visible to you*, 409 invalid state change, 413 upload too large, 422 validation, 429 rate limited, 503 external service unavailable.

| Method & path | Who | Notes |
|---|---|---|
| POST `/auth/register` | public | `fullName, phone(10 digits), password, email?, localityId?` → citizen + session |
| POST `/auth/login` · `/auth/logout` · GET `/auth/me` | | Rate limited (10/15 min) |
| GET `/meta` | public | Departments, localities, category trees, status labels |
| POST/GET `/issues` · GET/PATCH `/issues/:id` | signed in | List is scoped: citizens own, staff department. Filters: `status` (comma list), `categoryId, localityId, q, from, to, assignedTo=me|unassigned, overdue, sort, page, pageSize` |
| POST `/issues/:id/transitions` | citizen/staff | `{to, reason?, visibility?, duplicateOfId?}` validated against the workflow |
| POST `/issues/:id/assign` · `/updates` · `/attachments` · `/feedback` | | `assign`/`updates`: staff in scope; `attachments`: multipart `files`, `isPublic`, `purpose`; `feedback`: reporter, on Resolved |
| same under `/facility-requests` | | transitions add `scheduledFor` (YYYY-MM-DD, required for Scheduled); no `/feedback` |
| GET `/attachments/:id` | public/private | Public only if flagged public AND record is public; otherwise owner/staff in scope |
| GET `/map/markers` | public | `type, view=public|private, categoryId, localityId, status, from, to`. `private` needs sign-in |
| GET `/map/summary` | public | Counts of public records by status |
| GET `/geo/search?q=` | public | Address search proxy; 503 with a friendly message if the provider fails |
| GET `/dashboard` | signed in | Citizen counters or staff queue counters |
| GET `/analytics/overview` | staff | Role-scoped metrics + `definitions` |
| GET `/notifications` · POST `/notifications/:id/read` · `/notifications/read-all` | signed in | |
| GET/POST `/admin/users` · PATCH `/admin/users/:id` | dept admin / super admin | Dept admins: officers of their own department only |
| GET/POST `/admin/categories` · PATCH `/admin/categories/:id` | super admin | |
| GET `/admin/audit-logs` · `/admin/jobs` · POST `/admin/jobs/:id/retry` | super admin | |

Workflows (statuses and allowed transitions) are defined once in `backend/src/services/workflows.js`.
