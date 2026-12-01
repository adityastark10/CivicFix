import { useState, type FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { isStaff, useAuth } from '../auth/AuthContext'
import { ApiError, get, patch, post } from '../api/client'
import { useLoad } from '../lib/hooks'
import type { Kind, RecordDetail } from '../api/types'
import { CategoryIcon, DemoBanner, ErrorBox, Field, Loading, StatusBadge } from '../components/ui'
import { fmtDate, fmtDateTime } from '../lib/status'

function useAction(onDone: (r: RecordDetail) => void) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<ApiError | null>(null)
  const run = async (fn: () => Promise<RecordDetail>) => {
    setBusy(true); setErr(null)
    try { onDone(await fn()); return true } catch (e) { setErr(e instanceof ApiError ? e : new ApiError(0, 'Something went wrong.')); return false } finally { setBusy(false) }
  }
  return { busy, err, run }
}

export default function RecordDetailPage({ kind }: { kind: Kind }) {
  const { id } = useParams(); const { user } = useAuth(); const loc = useLocation() as any
  const base = kind === 'issue' ? '/issues' : '/facility-requests'
  const { data, error, loading, reload } = useLoad<RecordDetail>(() => get(`${base}/${id}`), [kind, id])
  const [rec, setRec] = useState<RecordDetail | null>(null)
  const r = rec && rec.id === data?.id ? rec : data
  const staff = isStaff(user)
  if (loading && !r) return <Loading />
  if (error || !r) return <div className="stack"><ErrorBox message={error || 'Not found.'} /><Link to={base}>← Back to the list</Link></div>
  const update = (x: RecordDetail) => setRec(x)
  return (
    <div className="stack">
      <p><Link to={base}>← {staff ? 'Back to queue' : kind === 'issue' ? 'My issue reports' : 'My facility requests'}</Link></p>
      {loc.state?.flash && <div className="alert success" role="status">{loc.state.flash}</div>}
      {r.isDemo && <DemoBanner />}
      <div className="card">
        <div className="row between">
          <span className="muted small">{r.reference} · {kind === 'issue' ? 'Issue report' : 'Facility request'}</span>
          <div className="row"><StatusBadge status={r.status} label={r.statusLabel} />{r.overdue && <span className="chip tone-bad">Overdue</span>}</div>
        </div>
        <h1 style={{ marginTop: 8 }}>{r.title}</h1>
        <div className="row small muted">
          <span className="row" style={{ gap: 6 }}><CategoryIcon name={r.category.icon} size={14} />{r.category.parentName ? `${r.category.parentName}: ` : ''}{r.category.name}</span>
          <span>Department: {r.departmentName}</span><span>Submitted {fmtDate(r.createdAt)}</span>
          {r.priority && staff && <span className="chip">Priority: {r.priority}</span>}
          {r.dueAt && <span>Target date {fmtDate(r.dueAt)}</span>}
        </div>
        <p style={{ marginTop: 14, whiteSpace: 'pre-wrap' }}>{r.description}</p>
        {r.benefit && <><h3>Reason / benefit</h3><p style={{ whiteSpace: 'pre-wrap' }}>{r.benefit}</p></>}
        <h3>Location</h3>
        <p>{r.locationText}{r.landmark ? ` (near ${r.landmark})` : ''} · {r.locality.name}, {r.locality.city}{r.latitude != null && <span className="muted small"> · pin at {r.latitude}, {r.longitude}</span>}</p>
        {r.decisionReason && <div className="alert info"><strong>Decision note:</strong> {r.decisionReason}</div>}
        {r.scheduledFor && <p><strong>Scheduled for:</strong> {fmtDate(r.scheduledFor)}</p>}
        {r.duplicateOfId && <p className="muted">Marked as a duplicate of report #{r.duplicateOfId}.</p>}
        {r.feedback && <p>Your feedback: {'★'.repeat(r.feedback.rating)}{'☆'.repeat(5 - r.feedback.rating)} {r.feedback.comment}</p>}
        {staff && r.citizen && <div className="card tight" style={{ marginTop: 10 }}><strong>Reporter (private):</strong> {r.citizen.name} · {r.citizen.phone}{r.assigneeName ? <> · Assigned to <strong>{r.assigneeName}</strong></> : ' · Unassigned'}</div>}
        {!staff && <p className="small muted">{r.assigned ? 'An officer is assigned to this.' : 'Not yet assigned to an officer.'}</p>}
        {r.attachments.length > 0 && <><h3>Photos</h3><div className="photo-grid">{r.attachments.map((a) => <a key={a.id} href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer"><img src={`/api/attachments/${a.id}`} alt={`${a.purpose === 'completion' ? 'Completion evidence' : 'Photo'}: ${a.name}`} loading="lazy" /></a>)}</div></>}
      </div>

      <div className="grid cols-2">
        <div className="card">
          <h2>Progress history</h2>
          <ol className="timeline" aria-label="Status history">
            {[...r.history].reverse().map((h) => (
              <li key={h.id} className={h.visibility === 'internal' ? 'internal' : ''}>
                <strong>{h.toLabel}</strong>{h.visibility === 'internal' && <span className="chip" style={{ marginLeft: 6 }}>Internal</span>}
                {h.reason && <div>{h.reason}</div>}
                <div className="when">{fmtDateTime(h.at)} · {h.actorName}{h.actorRole !== 'citizen' && h.actorRole ? ' (staff)' : ''}</div>
              </li>
            ))}
          </ol>
          {r.updates.length > 0 && <><h3>Updates</h3><ul className="record-list">{[...r.updates].reverse().map((u) => (
            <li key={u.id} className="card tight">{u.visibility === 'internal' && <span className="chip">Internal note</span>} {u.body}<div className="small muted">{fmtDateTime(u.at)} · {u.authorName}</div></li>))}</ul></>}
        </div>
        <div className="stack">
          {!staff && <CitizenActions r={r} kind={kind} base={base} onUpdate={update} onReload={reload} />}
          {staff && <StaffActions r={r} kind={kind} base={base} onUpdate={update} />}
        </div>
      </div>
    </div>
  )
}

function CitizenActions({ r, kind, base, onUpdate }: { r: RecordDetail; kind: Kind; base: string; onUpdate: (r: RecordDetail) => void; onReload: () => void }) {
  const [reason, setReason] = useState(''); const [rating, setRating] = useState(5); const [comment, setComment] = useState(''); const [files, setFiles] = useState<File[]>([]); const [isPublic, setIsPublic] = useState(false)
  const { busy, err, run } = useAction(onUpdate); const [fileMsg, setFileMsg] = useState('')
  const give = r.allowedTransitions.find((t) => t.to === 'under_review'); const reopen = r.allowedTransitions.find((t) => t.to === 'reopened')
  const canUpload = !['rejected', 'duplicate', 'closed'].includes(r.status)
  async function upload(e: FormEvent) {
    e.preventDefault(); if (!files.length) return
    const fd = new FormData(); files.forEach((f) => fd.append('files', f)); fd.append('isPublic', String(isPublic))
    setFileMsg('')
    try { await post(`${base}/${r.id}/attachments`, fd); onUpdate(await get(`${base}/${r.id}`)); setFiles([]); setFileMsg('Photos added.') } catch (x) { setFileMsg(x instanceof ApiError ? x.message : 'Upload failed.') }
  }
  return (
    <>
      {err && <ErrorBox message={err.message} />}
      {give && <form className="card" onSubmit={(e) => { e.preventDefault(); run(() => post(`${base}/${r.id}/transitions`, { to: 'under_review', reason })) }}>
        <h2>Information requested</h2><p className="muted">Staff need more information. Reply here and the review will continue.</p>
        <Field label="Your reply *" htmlFor="reply" error={err?.fieldErrors.reason}><textarea id="reply" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <button className="btn primary" disabled={busy}>Send information</button></form>}
      {r.awaitingFeedback && <form className="card" onSubmit={(e) => { e.preventDefault(); run(() => post(`${base}/${r.id}/feedback`, { rating, comment })) }}>
        <h2>Was this fixed?</h2><p className="muted">Confirm the work and rate it. This closes the report. If it is not fixed, reopen it instead.</p>
        <Field label="Rating" htmlFor="rating"><select id="rating" value={rating} onChange={(e) => setRating(Number(e.target.value))}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} {'★'.repeat(n)}</option>)}</select></Field>
        <Field label="Comment (optional)" htmlFor="comment"><textarea id="comment" maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        <button className="btn primary" disabled={busy}>Confirm resolved & close</button></form>}
      {reopen && <form className="card" onSubmit={(e) => { e.preventDefault(); run(() => post(`${base}/${r.id}/transitions`, { to: 'reopened', reason })) }}>
        <h2>Not fixed?</h2><p className="muted">Tell us what is still wrong and the report will be reopened.</p>
        <Field label="What is still wrong? *" htmlFor="reopen" error={err?.fieldErrors.reason}><textarea id="reopen" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <button className="btn" disabled={busy}>Reopen</button></form>}
      {canUpload && <form className="card" onSubmit={upload}>
        <h2>Add photos</h2>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="Choose photos" onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 3))} />
        <label className="check" style={{ margin: '10px 0' }}><input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} /><span>Allow public display once verified</span></label>
        <button className="btn" disabled={!files.length}>Upload</button>{fileMsg && <p role="status" className="small">{fileMsg}</p>}</form>}
      {!give && !r.awaitingFeedback && !reopen && <div className="card"><h2>What happens next?</h2><p className="muted">{kind === 'issue' ? 'Staff review the report, verify it, assign a crew and keep you updated here and in your notifications.' : 'Staff review the request and record a decision. Approval does not mean funded or scheduled; you will see a reason for any rejection or deferral.'}</p></div>}
    </>
  )
}

function StaffActions({ r, kind, base, onUpdate }: { r: RecordDetail; kind: Kind; base: string; onUpdate: (r: RecordDetail) => void }) {
  const [to, setTo] = useState(''); const [reason, setReason] = useState(''); const [visibility, setVisibility] = useState('public'); const [dup, setDup] = useState(''); const [sched, setSched] = useState('')
  const [assignTo, setAssignTo] = useState(''); const [note, setNote] = useState(''); const [noteVis, setNoteVis] = useState('internal'); const [files, setFiles] = useState<File[]>([]); const [evPublic, setEvPublic] = useState(false); const [msg, setMsg] = useState('')
  const trn = useAction(onUpdate); const asg = useAction(onUpdate); const upd = useAction(onUpdate); const pri = useAction(onUpdate)
  const spec = r.allowedTransitions.find((t) => t.to === to)
  async function uploadEvidence(e: FormEvent) {
    e.preventDefault(); if (!files.length) return
    const fd = new FormData(); files.forEach((f) => fd.append('files', f)); fd.append('purpose', 'completion'); fd.append('isPublic', String(evPublic)); setMsg('')
    try { await post(`${base}/${r.id}/attachments`, fd); onUpdate(await get(`${base}/${r.id}`)); setFiles([]); setMsg('Evidence added.') } catch (x) { setMsg(x instanceof ApiError ? x.message : 'Upload failed.') }
  }
  return (
    <>
      <form className="card" onSubmit={(e) => { e.preventDefault(); trn.run(() => post(`${base}/${r.id}/transitions`, { to, reason: reason || undefined, visibility, duplicateOfId: dup || undefined, scheduledFor: sched || undefined })).then((ok) => { if (ok) { setTo(''); setReason(''); setDup(''); setSched('') } }) }}>
        <h2>Change status</h2>
        {r.allowedTransitions.length === 0 ? <p className="muted">No further status changes are possible from “{r.statusLabel}”.</p> : <>
          {trn.err && <ErrorBox message={trn.err.message} />}
          <Field label="Move to" htmlFor="to"><select id="to" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Select next status…</option>{r.allowedTransitions.map((t) => <option key={t.to} value={t.to}>{t.label}</option>)}</select></Field>
          {spec?.needsDuplicateOf && <Field label="Original report id *" htmlFor="dup" error={trn.err?.fieldErrors.duplicateOfId} hint="The numeric id of the report this duplicates (shown at the end of its web address)."><input id="dup" inputMode="numeric" value={dup} onChange={(e) => setDup(e.target.value)} /></Field>}
          {spec?.needsScheduledFor && <Field label="Scheduled date *" htmlFor="sched" error={trn.err?.fieldErrors.scheduledFor}><input id="sched" type="date" value={sched} onChange={(e) => setSched(e.target.value)} /></Field>}
          {spec && <Field label={spec.reason === 'required' ? 'Reason (shown to the citizen) *' : 'Note (optional)'} htmlFor="why" error={trn.err?.fieldErrors.reason}><textarea id="why" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
          {spec && spec.reason !== 'required' && <Field label="Note visibility" htmlFor="vis"><select id="vis" value={visibility} onChange={(e) => setVisibility(e.target.value)}><option value="public">Visible to the citizen</option><option value="internal">Internal only</option></select></Field>}
          <button className="btn primary" disabled={!to || trn.busy}>Apply</button></>}
      </form>
      <form className="card" onSubmit={(e) => { e.preventDefault(); asg.run(() => post(`${base}/${r.id}/assign`, { assignedTo: Number(assignTo) })) }}>
        <h2>Assign</h2>{asg.err && <ErrorBox message={asg.err.message} />}
        {r.canAssign ? <><Field label="Officer" htmlFor="assignee"><select id="assignee" value={assignTo} onChange={(e) => setAssignTo(e.target.value)}><option value="">Select officer…</option>{r.assignableStaff?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <button className="btn" disabled={!assignTo || asg.busy}>Assign</button></> : <p className="muted">You cannot assign this record.</p>}
        {r.assignments && r.assignments.length > 0 && <p className="small muted" style={{ marginTop: 8 }}>History: {r.assignments.map((a) => `${a.assignedTo} (by ${a.assignedBy}, ${fmtDate(a.at)})`).join(' → ')}</p>}
      </form>
      <form className="card" onSubmit={(e) => { e.preventDefault(); upd.run(() => post(`${base}/${r.id}/updates`, { body: note, visibility: noteVis })).then((ok) => ok && setNote('')) }}>
        <h2>Post an update</h2>{upd.err && <ErrorBox message={upd.err.message} />}
        <Field label="Update" htmlFor="note" error={upd.err?.fieldErrors.body}><textarea id="note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label="Visibility" htmlFor="notevis"><select id="notevis" value={noteVis} onChange={(e) => setNoteVis(e.target.value)}><option value="internal">Internal note (staff only)</option><option value="public">Public update (citizen is notified)</option></select></Field>
        <button className="btn" disabled={!note.trim() || upd.busy}>Post</button>
      </form>
      {kind === 'issue' && <form className="card" onSubmit={(e) => { e.preventDefault(); pri.run(() => patch(`${base}/${r.id}`, { priority: (e.currentTarget.elements.namedItem('priority') as HTMLSelectElement).value })) }}>
        <h2>Priority</h2><div className="row"><select name="priority" aria-label="Priority" defaultValue={r.priority}>{['low', 'normal', 'high', 'urgent'].map((p) => <option key={p}>{p}</option>)}</select><button className="btn small" disabled={pri.busy}>Save</button></div></form>}
      <form className="card" onSubmit={uploadEvidence}>
        <h2>Completion evidence</h2><input type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="Choose evidence photos" onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 3))} />
        <label className="check" style={{ margin: '10px 0' }}><input type="checkbox" checked={evPublic} onChange={(e) => setEvPublic(e.target.checked)} /><span>Show publicly on the map</span></label>
        <button className="btn" disabled={!files.length}>Upload</button>{msg && <p role="status" className="small">{msg}</p>}
      </form>
    </>
  )
}
