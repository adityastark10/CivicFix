import { Link, useSearchParams } from 'react-router-dom'
import { isStaff, useAuth } from '../auth/AuthContext'
import { get, qs } from '../api/client'
import { useLoad } from '../lib/hooks'
import type { Kind, Paged, RecordItem } from '../api/types'
import { DemoBanner, Empty, ErrorBox, Loading, Pager, RecordCard } from '../components/ui'

// One list screen for both domains: citizens see their own records, staff see their scoped queue
// (the server enforces which; the UI just renders what it is given).
export default function RecordsList({ kind }: { kind: Kind }) {
  const { user, meta } = useAuth(); const [sp, setSp] = useSearchParams()
  const staff = isStaff(user)
  const base = kind === 'issue' ? '/issues' : '/facility-requests'
  const page = Number(sp.get('page') || 1)
  const params = { page, pageSize: 10, status: sp.get('status') || '', q: sp.get('q') || '', categoryId: sp.get('categoryId') || '', localityId: sp.get('localityId') || '',
    assignedTo: sp.get('assignedTo') || '', overdue: sp.get('overdue') || '', from: sp.get('from') || '', to: sp.get('to') || '' }
  const { data, error, loading } = useLoad<Paged<RecordItem>>(() => get(`${base}${qs(params)}`), [kind, sp.toString(), user?.id])
  const statuses = meta?.workflows[kind].statuses || {}
  const cats = (kind === 'issue' ? meta?.issueCategories : meta?.facilityCategories) || []
  const upd = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete('page'); setSp(n) }
  const hasFilters = ['status', 'q', 'categoryId', 'localityId', 'assignedTo', 'overdue', 'from', 'to'].some((k) => sp.get(k))
  const title = kind === 'issue' ? (staff ? 'Issue report queue' : 'My issue reports') : (staff ? 'Facility request queue' : 'My facility requests')
  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>{title}</h1><p className="muted">{kind === 'issue' ? 'Something that exists is damaged, unsafe or neglected.' : 'A public facility or improvement that is missing.'}</p></div>
        {!staff && <Link className="btn primary" to={kind === 'issue' ? '/report-issue' : '/request-facility'}>+ {kind === 'issue' ? 'Report an issue' : 'Request a facility'}</Link>}
      </div>
      <form className="filters card tight" role="search" onSubmit={(e) => e.preventDefault()} aria-label="Filter records">
        <div><label htmlFor="f-q" className="label">Search</label><input id="f-q" value={sp.get('q') || ''} onChange={(e) => upd('q', e.target.value)} placeholder="Title or reference" /></div>
        <div><label htmlFor="f-status" className="label">Status</label>
          <select id="f-status" value={sp.get('status') || ''} onChange={(e) => upd('status', e.target.value)}>
            <option value="">All</option>{Object.entries(statuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            {sp.get('status')?.includes(',') && <option value={sp.get('status')!}>{sp.get('status')!.split(',').map((s) => statuses[s]).join(' + ')}</option>}
          </select></div>
        {staff && <>
          <div><label htmlFor="f-cat" className="label">Category</label><select id="f-cat" value={sp.get('categoryId') || ''} onChange={(e) => upd('categoryId', e.target.value)}><option value="">All</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label htmlFor="f-loc" className="label">Locality</label><select id="f-loc" value={sp.get('localityId') || ''} onChange={(e) => upd('localityId', e.target.value)}><option value="">All</option>{meta?.localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
          <div><label htmlFor="f-as" className="label">Assignment</label><select id="f-as" value={sp.get('assignedTo') || ''} onChange={(e) => upd('assignedTo', e.target.value)}><option value="">Anyone</option><option value="me">Assigned to me</option><option value="unassigned">Unassigned</option></select></div>
          <div><label htmlFor="f-from" className="label">Submitted from</label><input id="f-from" type="date" value={sp.get('from') || ''} onChange={(e) => upd('from', e.target.value)} /></div>
          <div><label htmlFor="f-to" className="label">Submitted to</label><input id="f-to" type="date" value={sp.get('to') || ''} onChange={(e) => upd('to', e.target.value)} /></div>
          {kind === 'issue' && <label className="check"><input type="checkbox" checked={sp.get('overdue') === 'true'} onChange={(e) => upd('overdue', e.target.checked ? 'true' : '')} /><span>Overdue only</span></label>}
        </>}
        {hasFilters && <button type="button" className="btn small" onClick={() => setSp(new URLSearchParams())}>Clear filters</button>}
      </form>
      {loading && <Loading />}
      {error && <ErrorBox message={error} />}
      {data && data.data.some((r) => r.isDemo) && <DemoBanner />}
      {data && !loading && data.data.length === 0 && <Empty>{hasFilters ? 'Nothing matches these filters.' : staff ? 'Nothing in your queue right now.' : <>You have not submitted anything here yet. <Link to={kind === 'issue' ? '/report-issue' : '/request-facility'}>Start now</Link>.</>}</Empty>}
      {data && data.data.length > 0 && <ul className="record-list" aria-live="polite">{data.data.map((r) => <RecordCard key={r.id} r={r} to={`${base}/${r.id}`} />)}</ul>}
      {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n) }} />}
    </div>
  )
}
