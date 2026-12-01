# Project tracker

Legend: ✅ implemented and verified by tests/build · 🟡 implemented, not covered by automated UI tests

| # | Milestone (Cognifyz task) | Status | Evidence |
|---|---|---|---|
| M1 | Forms, Express endpoints, server rendering/forms | ✅ (React SPA instead of EJS, see ADR-001) | Issue and facility forms; `POST /api/issues`, `/api/facility-requests` |
| M2 | Client + server validation, temporary storage | ✅ | zod validators; client checks in forms; server tests reject bypassed input. (Storage went straight to SQLite.) |
| M3 | Responsive design + CSS | 🟡 | `frontend/src/index.css`: responsive grid, mobile nav, focus states, reduced motion, status glyphs |
| M4 | Complex validation, DOM updates, client routing | 🟡 | Dynamic category→sub-category, counters, conditional fields, React Router |
| M5 | REST CRUD API + frontend integration | ✅ | Separate resources; API_DOCUMENTATION.md; pagination/filters; loading/empty/error states |
| M6 | Database, auth, authorization | ✅ | SQLite migrations, roles, sessions, record-level scope, history, audit; cross-user tests |
| M7 | External APIs, rate limits, failure handling | ✅ | OSM tiles + Nominatim proxy (timeout, cache, 1 req/s, fallback); rate limiters; tests for failure. OAuth intentionally **not** implemented (no real use case) |
| M8 | Middleware, jobs, caching | ✅ | Redacted logging, error middleware, notification outbox worker, TTL cache with invalidation |

Map & insights (spec §4A): ✅ API and 🟡 UI. Sample data is labelled; metrics have definitions.

## Open items / blockers
- Pilot geography is assumed (Kolkata/Howrah); confirm and load official ward boundaries.
- Public visibility policy is an assumption (redacted public map); confirm.
- Choose production map/geocoding provider and deployment target.
- Add browser end-to-end tests.
