// All timestamps are stored as UTC ISO-8601 strings (e.g. 2026-12-01T06:30:00.000Z).
const nowIso = () => new Date().toISOString()
const addDays = (iso, days) => new Date(new Date(iso).getTime() + days * 86_400_000).toISOString()
module.exports = { nowIso, addDays }
