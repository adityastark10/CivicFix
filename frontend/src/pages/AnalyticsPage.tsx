import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { get, qs } from '../api/client'
import { useLoad } from '../lib/hooks'
import { BarChart, DemoBanner, ErrorBox, Loading } from '../components/ui'
import { fmtDate, hoursLabel } from '../lib/status'

function Stat({ n, label, def, to }: { n: number | string; label: string; def?: string; to?: string }) {
  const inner = <><div className="num">{n}</div><div className="lbl">{label}</div>{def && <div className="def">{def}</div>}</>
  return to ? <Link to={to} className="stat" style={{ textDecoration: 'none', color: 'inherit' }}>{inner}</Link> : <div className="stat">{inner}</div>
}

export default function AnalyticsPage() {
  const { user, meta } = useAuth()
  const [f, setF] = useState({ from: '', to: '', localityId: '', departmentId: '' })
  const { data, error, loading } = useLoad(() => get(`/analytics/overview${qs(f)}`), [JSON.stringify(f)])
  const set = (k: string, v: string) => setF({ ...f, [k]: v })
  const d = data?.definitions || {}
  return (
    <div className="stack">
      <div className="page-head"><div><h1>Municipal insights</h1><p className="muted">{user?.role === 'super_admin' ? 'Platform-wide figures.' : `Figures for ${user?.departmentName}.`} Every number is computed from stored records; hover or read the definition under each tile. <Link to="/map">Open the map →</Link></p></div></div>
      <form className="filters card tight" role="search" onSubmit={(e) => e.preventDefault()} aria-label="Insight filters">
        <div><label className="label" htmlFor="a-from">Submitted from</label><input id="a-from" type="date" value={f.from} onChange={(e) => set('from', e.target.value)} /></div>
        <div><label className="label" htmlFor="a-to">Submitted to</label><input id="a-to" type="date" value={f.to} onChange={(e) => set('to', e.target.value)} /></div>
        <div><label className="label" htmlFor="a-loc">Locality</label><select id="a-loc" value={f.localityId} onChange={(e) => set('localityId', e.target.value)}><option value="">All</option>{meta?.localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
        {user?.role === 'super_admin' && <div><label className="label" htmlFor="a-dep">Department</label><select id="a-dep" value={f.departmentId} onChange={(e) => set('departmentId', e.target.value)}><option value="">All</option>{meta?.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>}
      </form>
      {loading && <Loading />}{error && <ErrorBox message={error} />}
      {data && <>
        {data.containsDemoData && <DemoBanner />}
        <section aria-labelledby="h-issues" className="stack">
          <h2 id="h-issues">Issue reports <span className="chip">{data.issues.total} in range</span></h2>
          <div className="grid cols-4">
            <Stat n={data.issues.awaitingReview} label="New / awaiting review" def={d['issues.awaitingReview']} to="/issues?status=submitted,under_review" />
            <Stat n={data.issues.needsInformation} label="Needs information" def={d['issues.needsInformation']} to="/issues?status=needs_information" />
            <Stat n={data.issues.verifiedNotStarted} label="Verified, work not started" def={d['issues.verifiedNotStarted']} to="/issues?status=verified" />
            <Stat n={data.issues.inProgress} label="In progress" def={d['issues.inProgress']} to="/issues?status=in_progress" />
            <Stat n={data.issues.resolved} label="Resolved / completed" def={d['issues.resolved']} to="/issues?status=resolved,closed" />
            <Stat n={data.issues.reopened} label="Reopened" def={d['issues.reopened']} to="/issues?status=reopened" />
            <Stat n={data.issues.rejected} label="Rejected" def={d['issues.rejected']} />
            <Stat n={data.issues.duplicate} label="Duplicates" def={d['issues.duplicate']} />
            <Stat n={data.issues.overdue} label="Overdue" def={d['issues.overdue']} to="/issues?overdue=true" />
            <Stat n={data.issues.resolutionRate ? `${data.issues.resolutionRate.value}%` : 'n/a'} label="Resolution rate" def={data.issues.resolutionRate ? `${data.issues.resolutionRate.numerator} resolved ÷ ${data.issues.resolutionRate.denominator} eligible. ${d['issues.resolutionRate']}` : d['issues.resolutionRate']} />
            <Stat n={hoursLabel(data.issues.avgHoursToFirstReview?.value)} label="Avg. time to first review" def={`${d['issues.avgHoursToFirstReview']}${data.issues.avgHoursToFirstReview ? ` (n=${data.issues.avgHoursToFirstReview.sample})` : ''}`} />
            <Stat n={hoursLabel(data.issues.avgHoursToResolution?.value)} label="Avg. time to resolution" def={`${d['issues.avgHoursToResolution']}${data.issues.avgHoursToResolution ? ` (n=${data.issues.avgHoursToResolution.sample})` : ''}`} />
          </div>
          <div className="grid cols-2">
            <div className="card"><h3>Reports by category</h3><BarChart label="Issue reports by category" rows={data.issues.byCategory} /></div>
            <div className="card"><h3>Reports by locality</h3><BarChart label="Issue reports by locality" rows={data.issues.byLocality} /></div>
          </div>
        </section>
        <section aria-labelledby="h-fac" className="stack">
          <h2 id="h-fac">Facility requests <span className="chip">{data.facilities.total} in range</span></h2>
          <div className="grid cols-4">
            <Stat n={data.facilities.awaitingSanction} label="Awaiting sanction decision" def={d['facilities.awaitingSanction']} to="/facility-requests?status=submitted,under_review" />
            <Stat n={data.facilities.needsInformation} label="Needs information" def={d['facilities.needsInformation']} to="/facility-requests?status=needs_information" />
            <Stat n={data.facilities.approvedNotStarted} label="Approved, not yet scheduled" def={d['facilities.approvedNotStarted']} to="/facility-requests?status=approved" />
            <Stat n={data.facilities.scheduledOrInProgress} label="Scheduled or in progress" def={d['facilities.scheduledOrInProgress']} to="/facility-requests?status=scheduled,in_progress" />
            <Stat n={data.facilities.implemented} label="Implemented / closed" def={d['facilities.implemented']} to="/facility-requests?status=implemented,closed" />
            <Stat n={data.facilities.rejected} label="Rejected" def={d['facilities.rejected']} to="/facility-requests?status=rejected" />
            <Stat n={data.facilities.deferred} label="Deferred" def={d['facilities.deferred']} to="/facility-requests?status=deferred" />
          </div>
          <div className="grid cols-2">
            <div className="card"><h3>Requests by category</h3><BarChart label="Facility requests by category" rows={data.facilities.byCategory} /></div>
            <div className="card"><h3>Rejected or deferred (with reasons)</h3>
              {data.facilities.rejectedOrDeferredReasons.length === 0 ? <p className="muted small">None in this range.</p> : <ul className="record-list">{data.facilities.rejectedOrDeferredReasons.map((x: any) => <li key={x.reference} className="card tight"><strong>{x.reference}</strong> · {x.status}<div className="small">{x.reason}</div></li>)}</ul>}</div>
          </div>
        </section>
        <section aria-labelledby="h-month" className="card"><h2 id="h-month">Monthly submissions vs completions</h2>
          {data.monthly.length === 0 ? <p className="muted">No data yet.</p> : <div className="table-wrap"><table><thead><tr><th>Month</th><th>Issues submitted</th><th>Issues resolved</th><th>Facility requests submitted</th><th>Facilities implemented</th></tr></thead>
            <tbody>{data.monthly.map((m: any) => <tr key={m.month}><td>{m.month}</td><td>{m.issuesSubmitted}</td><td>{m.issuesResolved}</td><td>{m.facilitiesSubmitted}</td><td>{m.facilitiesImplemented}</td></tr>)}</tbody></table></div>}</section>
        <section aria-labelledby="h-dept" className="card"><h2 id="h-dept">Department workload</h2>
          <div className="table-wrap"><table><thead><tr><th>Department</th><th>Open issues</th><th>Overdue</th><th>Resolved</th><th>Facility requests awaiting decision</th><th>Implemented</th></tr></thead>
            <tbody>{data.departments.map((x: any) => <tr key={x.departmentId}><td>{x.name}</td><td>{x.issuesOpen}</td><td>{x.issuesOverdue}</td><td>{x.issuesResolved}</td><td>{x.facilitiesAwaiting}</td><td>{x.facilitiesImplemented}</td></tr>)}</tbody></table></div>
          {data.officers.length > 0 && <><h3 style={{ marginTop: 18 }}>Officer workload (open items)</h3><div className="table-wrap"><table><thead><tr><th>Officer</th><th>Department</th><th>Open issues</th><th>Open facility requests</th></tr></thead>
            <tbody>{data.officers.map((o: any) => <tr key={o.id}><td>{o.name}</td><td>{o.department}</td><td>{o.openIssues}</td><td>{o.openFacilities}</td></tr>)}</tbody></table></div></>}
        </section>
        <p className="small muted">Generated {fmtDate(data.generatedAt)}{data.cached ? ' (cached for up to a minute)' : ''}. Combined totals are never shown: issue reports and facility requests have different lifecycles.</p>
      </>}
    </div>
  )
}
