# Testing

```bash
cd backend && npm test         # node:test, in-memory SQLite, real HTTP against the Express app
cd frontend && npx tsc --noEmit && npm run build   # type-check and production build
```

29 backend integration tests cover: validation (missing/malformed/oversized/wrong-kind), registration/login/logout, bcrypt hashing, HttpOnly cookie, CSRF + Origin checks, disabled users, **citizen cannot read another citizen's record (IDOR)**, **officer cannot act outside their department**, allowed/forbidden workflow transitions, reasons required (rejection/deferral public), approval ≠ scheduling, status history, internal-vs-public notes, duplicate/reopen/feedback, assignment rules, map redaction (no PII, rounded coordinates, unreviewed hidden), private map view, upload content verification (fake image, SVG, oversize), attachment access rules, analytics definitions and role scoping, cache invalidation, overdue, notification retry/failed/admin-retry **without duplicates**, geocoder failure and success, admin role boundaries and session revocation, configurable categories.

Not yet covered: automated browser end-to-end tests of the React UI (UI was type-checked, built and exercised through the same API; see PROJECT_TRACKER).
