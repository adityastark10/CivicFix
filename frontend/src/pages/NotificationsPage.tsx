import { Link } from 'react-router-dom'
import { get, post } from '../api/client'
import { useLoad } from '../lib/hooks'
import { Empty, ErrorBox, Loading } from '../components/ui'
import { fmtDateTime } from '../lib/status'

export default function NotificationsPage() {
  const { data, error, loading, reload } = useLoad(() => get('/notifications'), [])
  return (
    <div className="stack">
      <div className="page-head"><div><h1>Notifications</h1><p className="muted">Updates about your reports, requests and assignments.</p></div>
        {data?.unread > 0 && <button className="btn" onClick={async () => { await post('/notifications/read-all'); reload() }}>Mark all as read</button>}</div>
      {loading && <Loading />}{error && <ErrorBox message={error} />}
      {data && data.items.length === 0 && <Empty>No notifications yet.</Empty>}
      {data && <ul className="record-list">{data.items.map((n: any) => {
        const to = n.entity_type === 'issue' ? `/issues/${n.entity_id}` : n.entity_type === 'facility' ? `/facility-requests/${n.entity_id}` : null
        return <li key={n.id} className="card tight" style={{ borderColor: n.read_at ? undefined : 'var(--brand)' }}>
          <div className="row between"><strong>{n.read_at ? '' : '● '}{n.title}</strong><span className="small muted">{fmtDateTime(n.created_at)}</span></div>
          <div>{n.body}</div>
          <div className="row small">{to && <Link to={to}>Open record →</Link>}{!n.read_at && <button className="btn small" onClick={async () => { await post(`/notifications/${n.id}/read`); reload() }}>Mark read</button>}</div></li>
      })}</ul>}
    </div>
  )
}
