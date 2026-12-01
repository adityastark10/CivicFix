import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ICON_PATHS } from '../lib/icons'
import { STATUS_STYLE, fmtDate } from '../lib/status'
import type { RecordItem } from '../api/types'

export function StatusBadge({ status, label }: { status: string; label: string }) {
  const s = STATUS_STYLE[status] || { tone: 'muted', glyph: '•' }
  return <span className={`status tone-${s.tone}`}><span className="glyph" aria-hidden="true">{s.glyph}</span>{label}</span>
}
export function CategoryIcon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON_PATHS[name] || ICON_PATHS.pin} /></svg>
}
export const Loading = ({ label = 'Loading…' }: { label?: string }) => <p role="status" className="muted"><span className="spinner" aria-hidden="true" /> {label}</p>
export const ErrorBox = ({ message }: { message: string }) => <div className="alert error" role="alert">{message}</div>
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>
export const DemoBanner = () => (
  <div className="alert demo" role="note"><strong>Sample data.</strong> Some records shown here are demonstration data (marked “Sample”), not real municipal reports or performance.</div>
)

export function Field({ label, error, hint, children, htmlFor }: { label: string; error?: string; hint?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && !error && <div className="hint" id={`${htmlFor}-hint`}>{hint}</div>}
      {error && <div className="error-text" id={`${htmlFor}-err`} role="alert">{error}</div>}
    </div>
  )
}

export function RecordCard({ r, to }: { r: RecordItem; to: string }) {
  return (
    <li>
      <Link className="record" to={to}>
        <div className="row between">
          <span className="small muted">{r.reference} · {r.kind === 'issue' ? 'Issue report' : 'Facility request'}</span>
          <StatusBadge status={r.status} label={r.statusLabel} />
        </div>
        <div className="title">{r.title}</div>
        <div className="row small muted">
          <span className="row" style={{ gap: 6 }}><CategoryIcon name={r.category.icon} size={14} /> {r.category.parentName ? `${r.category.parentName}: ` : ''}{r.category.name}</span>
          <span>{r.locality.name}</span><span>{fmtDate(r.createdAt)}</span>
          {r.overdue && <span className="chip tone-bad">Overdue</span>}
          {r.isDemo && <span className="chip demo">Sample</span>}
        </div>
      </Link>
    </li>
  )
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (pages <= 1) return null
  return (
    <nav className="pager" aria-label="Pagination">
      <button className="btn small" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Previous</button>
      <span className="small muted">Page {page} of {pages} · {total} total</span>
      <button className="btn small" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next →</button>
    </nav>
  )
}

export function BarChart({ rows, label }: { rows: { name: string; count: number }[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count))
  if (!rows.length) return <p className="muted small">No data for this period.</p>
  return (
    <div className="bars" role="list" aria-label={label}>
      {rows.map((r) => (
        <div className="bar-row" role="listitem" key={r.name}>
          <span>{r.name}</span>
          <div className="bar-track" aria-hidden="true"><div className="bar-fill" style={{ width: `${(r.count / max) * 100}%` }} /></div>
          <span className="v">{r.count}</span>
        </div>
      ))}
    </div>
  )
}
