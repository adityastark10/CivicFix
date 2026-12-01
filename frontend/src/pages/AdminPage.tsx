import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { ApiError, get, patch, post } from '../api/client'
import { useLoad } from '../lib/hooks'
import { ErrorBox, Field, Loading } from '../components/ui'
import { fmtDateTime } from '../lib/status'

export default function AdminPage() {
  const { user } = useAuth(); const sup = user?.role === 'super_admin'
  const [tab, setTab] = useState('users')
  const tabs = [['users', 'Staff & roles'], ...(sup ? [['categories', 'Categories'], ['jobs', 'Notification jobs'], ['audit', 'Audit log']] : [])]
  return (
    <div className="stack">
      <div className="page-head"><div><h1>Administration</h1><p className="muted">{sup ? 'Platform-wide.' : `Department: ${user?.departmentName}.`} Every change here is written to the audit log.</p></div></div>
      <div className="tabs" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'users' && <Users sup={sup} />}{tab === 'categories' && sup && <Categories />}{tab === 'jobs' && sup && <Jobs />}{tab === 'audit' && sup && <Audit />}
    </div>
  )
}

function Users({ sup }: { sup: boolean }) {
  const { meta, user } = useAuth(); const { data, error, loading, reload } = useLoad(() => get('/admin/users'), [])
  const [f, setF] = useState({ fullName: '', phone: '', password: '', role: 'officer', departmentId: '' }); const [errs, setErrs] = useState<Record<string, string>>({}); const [msg, setMsg] = useState('')
  async function create(e: FormEvent) {
    e.preventDefault(); setErrs({}); setMsg('')
    try { await post('/admin/users', { ...f, departmentId: f.departmentId || undefined }); setMsg('User created.'); setF({ ...f, fullName: '', phone: '', password: '' }); reload() }
    catch (x) { if (x instanceof ApiError) { setErrs(x.fieldErrors); setMsg(x.message) } }
  }
  async function change(id: number, body: Record<string, unknown>) { try { await patch(`/admin/users/${id}`, body); reload() } catch (x) { setMsg(x instanceof ApiError ? x.message : 'Failed.') } }
  return (
    <div className="grid cols-2">
      <div className="card"><h2>Create staff account</h2>{msg && <div className="alert info" role="status">{msg}</div>}
        <form onSubmit={create} noValidate>
          <Field label="Full name" htmlFor="u-name" error={errs.fullName}><input id="u-name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="Mobile number (sign-in)" htmlFor="u-phone" error={errs.phone}><input id="u-phone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Temporary password" htmlFor="u-pw" error={errs.password} hint="Share securely; the user should change it. Min 8 chars, letter + number."><input id="u-pw" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <Field label="Role" htmlFor="u-role"><select id="u-role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="officer">Officer</option>{sup && <><option value="dept_admin">Department administrator</option><option value="super_admin">Super administrator</option></>}</select></Field>
          {sup && f.role !== 'super_admin' && <Field label="Department" htmlFor="u-dept" error={errs.departmentId}><select id="u-dept" value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}><option value="">Select…</option>{meta?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>}
          <button className="btn primary">Create</button>
        </form></div>
      <div className="card"><h2>Staff</h2>{loading && <Loading />}{error && <ErrorBox message={error} />}
        {data && <div className="table-wrap"><table><thead><tr><th>Name</th><th>Role</th><th>Department</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{data.users.map((u: any) => <tr key={u.id}><td>{u.fullName}<div className="small muted">{u.phone}</div></td><td>{u.role.replace('_', ' ')}</td><td>{u.departmentName || 'All'}</td><td>{u.active ? 'Active' : 'Disabled'}</td>
            <td>{u.id !== user?.id && (u.role !== 'dept_admin' || sup) && u.role !== 'citizen' && <button className="btn small" onClick={() => change(u.id, { active: !u.active })}>{u.active ? 'Disable' : 'Enable'}</button>}</td></tr>)}</tbody></table></div>}</div>
    </div>
  )
}

function Categories() {
  const { meta } = useAuth(); const { data, error, loading, reload } = useLoad(() => get('/admin/categories'), [])
  const [f, setF] = useState({ kind: 'facility', code: '', name: '', departmentId: '', slaDays: '30' }); const [errs, setErrs] = useState<Record<string, string>>({}); const [msg, setMsg] = useState('')
  async function add(e: FormEvent) { e.preventDefault(); setErrs({}); setMsg(''); try { await post('/admin/categories', { ...f, departmentId: Number(f.departmentId) || undefined, slaDays: Number(f.slaDays) }); setMsg('Category added. Reload the page to see it in forms.'); reload() } catch (x) { if (x instanceof ApiError) { setErrs(x.fieldErrors); setMsg(x.message) } } }
  return (
    <div className="grid cols-2">
      <div className="card"><h2>Add a top-level category</h2>{msg && <div className="alert info" role="status">{msg}</div>}
        <form onSubmit={add} noValidate>
          <Field label="Type" htmlFor="c-kind"><select id="c-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="facility">Facility request</option><option value="issue">Issue report</option></select></Field>
          <Field label="Code" htmlFor="c-code" error={errs.code} hint="lowercase_with_underscores"><input id="c-code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
          <Field label="Name" htmlFor="c-name" error={errs.name}><input id="c-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Responsible department" htmlFor="c-dept" error={errs.departmentId}><select id="c-dept" value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}><option value="">Select…</option>{meta?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
          <Field label="Target days (SLA)" htmlFor="c-sla" error={errs.slaDays}><input id="c-sla" type="number" min={1} value={f.slaDays} onChange={(e) => setF({ ...f, slaDays: e.target.value })} /></Field>
          <button className="btn primary">Add</button></form></div>
      <div className="card"><h2>All categories</h2>{loading && <Loading />}{error && <ErrorBox message={error} />}
        {data && <div className="table-wrap"><table><thead><tr><th>Name</th><th>Type</th><th>SLA</th><th>Active</th></tr></thead>
          <tbody>{data.categories.map((c: any) => <tr key={c.id}><td>{c.parent_id ? '↳ ' : ''}{c.name}</td><td>{c.kind}</td><td>{c.sla_days}d</td><td><button className="btn small" onClick={async () => { await patch(`/admin/categories/${c.id}`, { active: !c.active }); reload() }}>{c.active ? 'Disable' : 'Enable'}</button></td></tr>)}</tbody></table></div>}</div>
    </div>
  )
}

function Jobs() {
  const { data, error, loading, reload } = useLoad(() => get('/admin/jobs'), [])
  return <div className="card"><h2>Notification jobs</h2><p className="muted">Notifications are delivered in the background. Failed jobs can be retried safely: delivery is idempotent, so no duplicates are created.</p>
    {loading && <Loading />}{error && <ErrorBox message={error} />}
    {data && (data.jobs.length === 0 ? <p className="muted">No jobs yet.</p> : <div className="table-wrap"><table><thead><tr><th>#</th><th>Title</th><th>Status</th><th>Attempts</th><th>Last error</th><th /></tr></thead>
      <tbody>{data.jobs.map((j: any) => <tr key={j.id}><td>{j.id}</td><td>{j.title}</td><td>{j.status}</td><td>{j.attempts}</td><td>{j.last_error || ''}</td><td>{j.status === 'failed' && <button className="btn small" onClick={async () => { await post(`/admin/jobs/${j.id}/retry`); reload() }}>Retry</button>}</td></tr>)}</tbody></table></div>)}</div>
}
function Audit() {
  const { data, error, loading } = useLoad(() => get('/admin/audit-logs?limit=100'), [])
  return <div className="card"><h2>Audit log</h2>{loading && <Loading />}{error && <ErrorBox message={error} />}
    {data && <div className="table-wrap"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead>
      <tbody>{data.logs.map((l: any) => <tr key={l.id}><td>{fmtDateTime(l.at)}</td><td>{l.actor || 'system'}</td><td>{l.action}</td><td>{l.entityType} {l.entityId}</td><td className="small muted">{l.detail ? JSON.stringify(l.detail) : ''}</td></tr>)}</tbody></table></div>}</div>
}
