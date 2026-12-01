# ADR-001: Stack and unconfirmed decisions (adopted as defaults; all changeable)

| Decision | Chosen | Why / how to change |
|---|---|---|
| Frontend | Keep React + Vite + TS SPA | Already in the repo; the spec allows it. Business rules stay on the server. EJS milestone not built. |
| Database | SQLite via better-sqlite3 | Zero-setup, transactional. All SQL is in `repositories/` and migrations are plain SQL for a later PostgreSQL port. |
| Auth | Server-side sessions (random token, SHA-256 stored), HTTP-only cookie, CSRF token + Origin check | Spec §9. Replaces JWT-in-header. OAuth not implemented: no real provider/use case. |
| Roles | citizen, officer, dept_admin, super_admin | Spec §3 proposed; centralised in `policies/access.js`. |
| Geography | Kolkata/Howrah sample localities | Spec recommendation; localities are data. |
| Public visibility | Redacted public map of verified/approved records | Spec recommendation; rules in `workflows.js` (`publicStatuses`). |
| Facility decisions | Staff decision only; no voting | Spec recommendation. |
| Maps | Leaflet + OSM tiles; Nominatim proxy | Light prototype use; swap `VITE_TILE_URL` / `GEOCODER_URL`. |
| Identity data | Phone + name only; no Aadhaar | Data minimisation. |
