import { Link, Navigate } from 'react-router-dom'
import { isStaff, useAuth } from '../auth/AuthContext'
import { get } from '../api/client'
import { useLoad } from '../lib/hooks'
import { ErrorBox, Loading } from '../components/ui'
import { fmtDateTime } from '../lib/status'

export function Landing() {
  const { user } = useAuth()
  if (user) return <Navigate to="/home" replace />
  return (
    <div className="stack">
      <section className="card center" style={{ padding: '36px 18px' }}>
        <h1 style={{ fontSize: '2rem' }}>Fix what’s broken. Ask for what’s missing.</h1>
        <p className="muted" style={{ maxWidth: 640, margin: '0 auto 18px' }}>CivicFix connects residents with municipal teams. Report a damaged streetlight or overflowing bin, or request a facility your locality does not have, and follow every step until it is done.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <Link className="btn primary" to="/register">Create an account</Link><Link className="btn" to="/login">Sign in</Link><Link className="btn" to="/map">Explore the city map</Link>
        </div>
      </section>
      <div className="grid cols-2">
        <div className="card"><h2>🔧 Report an issue</h2><p className="muted">Something that exists is damaged, unsafe, blocked or neglected: a pothole, a broken light, a blocked drain.</p></div>
        <div className="card"><h2>🏗️ Request a facility</h2><p className="muted">Something is missing: no streetlight on your lane, no dustbin at the bus stop, no drinking-water point.</p></div>
      </div>
    </div>
  )
}

function CountCard({ title, c, to }: { title: string; c: { open: number; in_progress: number; closed: number; total: number }; to: string }) {
  return (
    <div className="card">
      <div className="row between"><h2>{title}</h2><Link to={to}>View all →</Link></div>
      <div className="grid cols-3">
        <div className="stat"><div className="num">{c.open}</div><div className="lbl">Open</div></div>
        <div className="stat"><div className="num">{c.in_progress}</div><div className="lbl">In progress</div></div>
        <div className="stat"><div className="num">{c.closed}</div><div className="lbl">Closed</div></div>
      </div>
    </div>
  )
}

export function HomePage() {
  const { user } = useAuth()
  const { data, error, loading } = useLoad(() => get('/dashboard'), [user?.id])
  if (!user) return <Navigate to="/login" replace />
  if (loading) return <Loading />
  if (error || !data) return <ErrorBox message={error || 'Could not load your dashboard.'} />
  if (!isStaff(user)) {
    return (
      <div className="stack">
        <div className="page-head"><div><h1>Hello, {user.fullName.split(' ')[0]}</h1><p className="muted">What would you like to do today?</p></div></div>
        <div className="grid cols-2">
          <Link className="action-card" to="/report-issue"><span className="big">🔧 Report an Issue</span><span className="muted">Something exists but is damaged, unsafe or neglected.</span></Link>
          <Link className="action-card" to="/request-facility"><span className="big">🏗️ Request a Facility</span><span className="muted">A public facility or improvement is missing in your locality.</span></Link>
        </div>
        <div className="grid cols-2">
          <CountCard title="My issue reports" c={data.issues} to="/issues" />
          <CountCard title="My facility requests" c={data.facilities} to="/facility-requests" />
        </div>
        <div className="card">
          <div className="row between"><h2>Recent updates</h2><Link to="/notifications">All notifications →</Link></div>
          {data.recentNotifications.length === 0 ? <p className="muted">No updates yet. Updates about your reports appear here.</p> : (
            <ul className="record-list" style={{ marginTop: 8 }}>
              {data.recentNotifications.map((n: any) => (
                <li key={n.id} className="card tight"><strong>{n.title}</strong><div className="small muted">{n.body}</div><div className="small muted">{fmtDateTime(n.created_at)}</div></li>
              ))}
            </ul>
          )}
        </div>
        <div className="card"><h2>🗺️ Explore the city map</h2><p className="muted">See verified reports and approved requests around you.</p><Link className="btn" to="/map">Open map</Link></div>
      </div>
    )
  }
  const q = data.queue
  const scope = user.role === 'super_admin' ? 'all departments' : user.departmentName
  return (
    <div className="stack">
      <div className="page-head"><div><h1>Staff workspace</h1><p className="muted">{user.fullName} · {user.role.replace('_', ' ')} · {scope}</p></div></div>
      <div className="grid cols-4">
        <Link className="stat" to="/issues?status=submitted,under_review" style={{ textDecoration: 'none', color: 'inherit' }}><div className="num">{q.issuesAwaitingReview}</div><div className="lbl">Issue reports awaiting review</div></Link>
        <Link className="stat" to="/facility-requests?status=submitted,under_review" style={{ textDecoration: 'none', color: 'inherit' }}><div className="num">{q.facilitiesAwaitingDecision}</div><div className="lbl">Facility requests awaiting a decision</div></Link>
        <Link className="stat" to="/issues?assignedTo=me" style={{ textDecoration: 'none', color: 'inherit' }}><div className="num">{q.assignedToMe}</div><div className="lbl">Open items assigned to me</div></Link>
        <Link className="stat" to="/issues?status=in_progress" style={{ textDecoration: 'none', color: 'inherit' }}><div className="num">{q.issuesInProgress}</div><div className="lbl">Issues in progress</div></Link>
        <Link className="stat" to="/issues?overdue=true" style={{ textDecoration: 'none', color: 'inherit' }}><div className="num">{q.issuesOverdue}</div><div className="lbl">Overdue issue reports</div></Link>
      </div>
      <div className="grid cols-3">
        <Link className="action-card" to="/issues"><span className="big">Issue queue</span><span className="muted">Review, verify, assign and resolve reports.</span></Link>
        <Link className="action-card" to="/facility-requests"><span className="big">Facility queue</span><span className="muted">Review requests, record decisions and schedule work.</span></Link>
        <Link className="action-card" to="/analytics"><span className="big">Insights</span><span className="muted">Workload, resolution times and the city map.</span></Link>
      </div>
    </div>
  )
}
