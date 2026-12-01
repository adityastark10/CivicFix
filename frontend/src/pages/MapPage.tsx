import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { isStaff, useAuth } from '../auth/AuthContext'
import { get, qs } from '../api/client'
import { useLoad } from '../lib/hooks'
import type { Marker } from '../api/types'
import MapView, { markerKey } from '../components/MapView'
import { CategoryIcon, DemoBanner, ErrorBox, Loading, StatusBadge } from '../components/ui'
import { STATUS_STYLE, fmtDate, toneColor } from '../lib/status'

export default function MapPage() {
  const { user, meta } = useAuth(); const nav = useNavigate(); const staff = isStaff(user)
  const [f, setF] = useState({ type: 'all', categoryId: '', status: '', localityId: '', from: '', to: '', view: staff ? 'private' : 'public' })
  const [selected, setSelected] = useState<string | null>(null)
  const { data, error, loading } = useLoad(() => get(`/map/markers${qs({ ...f, view: f.view })}`), [JSON.stringify(f), user?.id])
  const summary = useLoad(() => get('/map/summary'), [])
  const markers: Marker[] = useMemo(() => (data ? [...data.issues, ...data.facilities] : []), [data])
  const set = (k: string, v: string) => setF({ ...f, [k]: v })
  const statusOptions = useMemo(() => {
    if (!meta) return []
    const pub = f.view === 'public'
    const out: { value: string; label: string }[] = []
    const add = (kind: 'issue' | 'facility') => {
      const wf = meta.workflows[kind]
      Object.entries(wf.statuses).forEach(([k, v]) => { if (!pub || wf.publicStatuses.includes(k)) if (!out.some((o) => o.value === k)) out.push({ value: k, label: v }) })
    }
    if (f.type !== 'facility') add('issue'); if (f.type !== 'issue') add('facility')
    return out
  }, [meta, f.type, f.view])
  const catGroups = f.type === 'facility' ? [] : meta?.issueCategories || []
  const facGroups = f.type === 'issue' ? [] : meta?.facilityCategories || []
  const open = (m: Marker) => nav(`${m.kind === 'issue' ? '/issues' : '/facility-requests'}/${m.id}`)
  const usedStatuses = Array.from(new Set(markers.map((m) => m.status)))
  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>City map</h1><p className="muted">{f.view === 'public' ? 'Verified issue reports and approved facility requests. Personal details are never shown.' : staff ? 'Operational view: all records in your scope, including unreviewed ones.' : 'Your own submissions, including ones not yet public.'}</p></div>
        {user && <div className="row" role="group" aria-label="Map view">
          <button className={`btn small ${f.view === 'public' ? 'primary' : ''}`} onClick={() => set('view', 'public')} aria-pressed={f.view === 'public'}>Public view</button>
          <button className={`btn small ${f.view === 'private' ? 'primary' : ''}`} onClick={() => set('view', 'private')} aria-pressed={f.view === 'private'}>{staff ? 'Operational view' : 'My submissions'}</button>
        </div>}
      </div>
      {markers.some((m) => m.isDemo) && <DemoBanner />}
      <form className="filters card tight" role="search" onSubmit={(e) => e.preventDefault()} aria-label="Map filters">
        <div><label className="label" htmlFor="m-type">Show</label><select id="m-type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, categoryId: '', status: '' })}><option value="all">Issues and facility requests</option><option value="issue">Issue reports only</option><option value="facility">Facility requests only</option></select></div>
        <div><label className="label" htmlFor="m-cat">Category</label><select id="m-cat" value={f.categoryId} onChange={(e) => set('categoryId', e.target.value)}><option value="">All</option>
          {catGroups.length > 0 && <optgroup label="Issue reports">{catGroups.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>}
          {facGroups.length > 0 && <optgroup label="Facility requests">{facGroups.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>}</select></div>
        <div><label className="label" htmlFor="m-status">Status</label><select id="m-status" value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">All</option>{statusOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
        <div><label className="label" htmlFor="m-loc">Locality</label><select id="m-loc" value={f.localityId} onChange={(e) => set('localityId', e.target.value)}><option value="">All</option>{meta?.localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
        <div><label className="label" htmlFor="m-from">From</label><input id="m-from" type="date" value={f.from} onChange={(e) => set('from', e.target.value)} /></div>
        <div><label className="label" htmlFor="m-to">To</label><input id="m-to" type="date" value={f.to} onChange={(e) => set('to', e.target.value)} /></div>
      </form>
      <div className="legend card tight" aria-label="Map legend">
        <strong>Legend:</strong>
        <span>● round marker = issue report</span><span>▢ dashed square = facility request</span>
        {usedStatuses.map((s) => { const st = STATUS_STYLE[s] || { tone: 'muted', glyph: '•' }; return <span key={s} style={{ color: toneColor[st.tone] }}><b aria-hidden="true">{st.glyph}</b> {(meta?.workflows.issue.statuses[s] || meta?.workflows.facility.statuses[s] || s)}</span> })}
      </div>
      <div className="map-layout">
        <div className="map-side" aria-label="Records in the current map view">
          {loading && <Loading label="Loading map data…" />}
          {error && <ErrorBox message={error} />}
          {!loading && !error && <p className="small muted" aria-live="polite">{markers.length} record{markers.length === 1 ? '' : 's'} with a map location{summary.data && f.view === 'public' ? '' : ''}</p>}
          {!loading && !error && markers.length === 0 && <div className="empty">No records match these filters{f.view === 'public' ? ' (only verified/approved records are public)' : ''}.</div>}
          <ul className="record-list">
            {markers.slice(0, 200).map((m) => (
              <li key={markerKey(m)}>
                <button className={`record ${selected === markerKey(m) ? 'selected' : ''}`} style={{ width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer' }} onClick={() => setSelected(markerKey(m))} aria-pressed={selected === markerKey(m)}>
                  <div className="row between"><span className="small muted">{m.reference}</span><StatusBadge status={m.status} label={m.statusLabel} /></div>
                  <div className="title">{m.title}</div>
                  <div className="small muted row" style={{ gap: 6 }}><CategoryIcon name={m.category.icon} size={13} />{m.category.name} · {m.place} · {fmtDate(m.createdAt)}</div>
                  {m.canOpen && <Link to={`${m.kind === 'issue' ? '/issues' : '/facility-requests'}/${m.id}`} className="small" onClick={(e) => e.stopPropagation()}>Open record →</Link>}
                </button>
              </li>))}
          </ul>
          {markers.length > 200 && <p className="small muted">Showing the first 200 in the list. Zoom the map or add filters to narrow down.</p>}
        </div>
        <div className="map-pane"><MapView markers={markers} selectedKey={selected} onSelect={(m) => setSelected(m ? markerKey(m) : null)} onOpen={open} /></div>
      </div>
      {summary.data && f.view === 'public' && (
        <div className="card"><h2>Public records by status</h2>
          <div className="grid cols-2">
            <div><h3>Issue reports</h3>{summary.data.issues.length ? <ul>{summary.data.issues.map((s: any) => <li key={s.status}>{s.label}: <strong>{s.count}</strong></li>)}</ul> : <p className="muted small">None yet.</p>}</div>
            <div><h3>Facility requests</h3>{summary.data.facilities.length ? <ul>{summary.data.facilities.map((s: any) => <li key={s.status}>{s.label}: <strong>{s.count}</strong></li>)}</ul> : <p className="muted small">None yet.</p>}</div>
          </div><p className="small muted">{summary.data.note}</p></div>
      )}
    </div>
  )
}
