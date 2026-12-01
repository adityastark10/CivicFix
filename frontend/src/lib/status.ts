// Status presentation. Meaning is carried by a glyph AND text (never colour alone).
export const STATUS_STYLE: Record<string, { tone: string; glyph: string }> = {
  submitted: { tone: 'new', glyph: '●' }, under_review: { tone: 'review', glyph: '◐' }, needs_information: { tone: 'warn', glyph: '?' },
  verified: { tone: 'info', glyph: '✓' }, approved: { tone: 'info', glyph: '✓' }, scheduled: { tone: 'info', glyph: '▣' },
  in_progress: { tone: 'progress', glyph: '▶' }, resolved: { tone: 'done', glyph: '✔' }, implemented: { tone: 'done', glyph: '✔' }, closed: { tone: 'done', glyph: '■' },
  rejected: { tone: 'bad', glyph: '✕' }, duplicate: { tone: 'muted', glyph: '⧉' }, deferred: { tone: 'warn', glyph: '❙❙' }, reopened: { tone: 'warn', glyph: '↺' },
}
export const toneColor: Record<string, string> = { new: '#7cb7ff', review: '#c9a3ff', warn: '#f2c14e', info: '#7cb7ff', progress: '#5ec8e5', done: '#5fd48b', bad: '#ff8a8a', muted: '#a9b7af' }
export const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')
export const fmtDateTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
export const hoursLabel = (h?: number | null) => (h == null ? 'n/a' : h < 48 ? `${h} h` : `${Math.round((h / 24) * 10) / 10} days`)
