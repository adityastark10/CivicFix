import { useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { ApiError, post } from '../api/client'
import type { Kind } from '../api/types'
import { Field } from '../components/ui'
import LocationPicker, { type LocationValue } from '../components/LocationPicker'

const COPY = {
  issue: { title: 'Report an issue', lead: 'Use this when something that already exists is damaged, unsafe, overflowing, blocked or neglected.', path: '/issues',
    hint: 'Broken streetlight, overflowing bin or damaged drain? That is an issue. If nothing exists yet, request a facility instead.' },
  facility: { title: 'Request a facility', lead: 'Use this when a public facility or improvement is missing in your locality.', path: '/facility-requests',
    hint: 'No streetlight, no bin or no drain at all? That is a facility request. If an existing one is broken, report an issue instead.' },
}

export default function RecordForm({ kind }: { kind: Kind }) {
  const { meta } = useAuth(); const nav = useNavigate(); const copy = COPY[kind]
  const [f, setF] = useState({ categoryId: '', subId: '', title: '', description: '', benefit: '' })
  const [loc, setLoc] = useState<LocationValue>({ localityId: '', locationText: '', landmark: '', latitude: null, longitude: null, locationSource: 'manual' })
  const [files, setFiles] = useState<File[]>([]); const [publicPhoto, setPublicPhoto] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({}); const [general, setGeneral] = useState(''); const [busy, setBusy] = useState(false)
  const cats = kind === 'issue' ? meta?.issueCategories : meta?.facilityCategories
  const parent = useMemo(() => cats?.find((c) => String(c.id) === f.categoryId), [cats, f.categoryId])
  if (!meta) return <p>Loading…</p>
  const set = (k: string, v: string) => { setF({ ...f, [k]: v, ...(k === 'categoryId' ? { subId: '' } : {}) }); setErrors({ ...errors, [k]: '' }) }
  const chosenId = parent?.children.length ? f.subId : f.categoryId

  function validate() {
    const e: Record<string, string> = {}
    if (!f.categoryId) e.categoryId = 'Choose a category.'
    else if (parent?.children.length && !f.subId) e.subId = 'Choose what best describes the problem.'
    if (f.title.trim().length < 5) e.title = 'Give a short title (at least 5 characters).'
    if (f.description.trim().length < 10) e.description = 'Describe it in at least 10 characters.'
    if (kind === 'facility' && f.benefit.trim().length < 10) e.benefit = 'Explain the benefit in at least 10 characters.'
    if (!loc.localityId) e.localityId = 'Choose a locality.'
    if (loc.locationText.trim().length < 3) e.locationText = 'Describe where it is.'
    return e
  }
  function onFiles(list: FileList | null) {
    const picked = Array.from(list || []).slice(0, 3)
    const bad = picked.find((p) => !['image/jpeg', 'image/png', 'image/webp'].includes(p.type) || p.size > 5 * 1024 * 1024)
    if (bad) { setErrors({ ...errors, files: 'Photos must be JPEG, PNG or WebP and 5 MB or smaller.' }); return }
    setErrors({ ...errors, files: '' }); setFiles(picked)
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault(); setGeneral('')
    const e = validate(); setErrors(e)
    if (Object.keys(e).length) { setGeneral('Please fix the highlighted fields.'); return }
    setBusy(true)
    try {
      const body: Record<string, unknown> = {
        categoryId: Number(chosenId), title: f.title, description: f.description, localityId: Number(loc.localityId),
        locationText: loc.locationText, landmark: loc.landmark || undefined, locationSource: loc.locationSource,
        latitude: loc.latitude ?? undefined, longitude: loc.longitude ?? undefined,
      }
      if (kind === 'facility') body.benefit = f.benefit
      const rec = await post(kind === 'issue' ? '/issues' : '/facility-requests', body)
      let flash = `Submitted. Your reference is ${rec.reference}.`
      if (files.length) {
        const fd = new FormData(); files.forEach((x) => fd.append('files', x)); fd.append('isPublic', String(publicPhoto))
        try { await post(`${kind === 'issue' ? '/issues' : '/facility-requests'}/${rec.id}/attachments`, fd) }
        catch (err) { flash += ` Your photos could not be uploaded (${err instanceof ApiError ? err.message : 'error'}). You can add them from the record page.` }
      }
      nav(`${copy.path}/${rec.id}`, { state: { flash } })
    } catch (err) {
      if (err instanceof ApiError) {
        const fe = { ...err.fieldErrors }; if (fe.categoryId && parent?.children.length) { fe.subId = fe.categoryId }
        setErrors(fe); setGeneral(err.status === 422 ? 'Please fix the highlighted fields.' : err.message)
      } else setGeneral('Could not submit. Please try again.')
    } finally { setBusy(false) }
  }

  return (
    <div className="card" style={{ maxWidth: 780, margin: '0 auto' }}>
      <h1>{copy.title}</h1><p className="muted">{copy.lead}</p>
      <div className="alert info">{copy.hint}</div>
      {general && <div className="alert error" role="alert">{general}</div>}
      <form onSubmit={submit} noValidate>
        <div className="grid cols-2">
          <Field label="Category *" htmlFor="categoryId" error={errors.categoryId}>
            <select id="categoryId" value={f.categoryId} onChange={(e) => set('categoryId', e.target.value)} aria-invalid={!!errors.categoryId}>
              <option value="">Select a category…</option>{cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          {parent && parent.children.length > 0 && (
            <Field label="What best describes it? *" htmlFor="subId" error={errors.subId}>
              <select id="subId" value={f.subId} onChange={(e) => set('subId', e.target.value)} aria-invalid={!!errors.subId}>
                <option value="">Select…</option>{parent.children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          )}
        </div>
        <Field label={kind === 'issue' ? 'Title *' : 'Facility requested *'} htmlFor="title" error={errors.title}>
          <input id="title" maxLength={120} value={f.title} onChange={(e) => set('title', e.target.value)} aria-invalid={!!errors.title} placeholder={kind === 'issue' ? 'e.g. Deep pothole outside the market' : 'e.g. Public dustbin at the bus stop'} />
          <div className="counter" aria-live="polite">{f.title.length}/120</div>
        </Field>
        <Field label={kind === 'issue' ? 'What is wrong? *' : 'What is needed? *'} htmlFor="description" error={errors.description} hint="Describe the problem, not people. Please do not include phone numbers or personal details: this text can appear on the public map after review.">
          <textarea id="description" maxLength={2000} value={f.description} onChange={(e) => set('description', e.target.value)} aria-invalid={!!errors.description} />
          <div className="counter" aria-live="polite">{f.description.length}/2000</div>
        </Field>
        {kind === 'facility' && (
          <Field label="Why is it needed? Who benefits? *" htmlFor="benefit" error={errors.benefit}>
            <textarea id="benefit" maxLength={1000} value={f.benefit} onChange={(e) => set('benefit', e.target.value)} aria-invalid={!!errors.benefit} />
            <div className="counter" aria-live="polite">{f.benefit.length}/1000</div>
          </Field>
        )}
        <LocationPicker value={loc} onChange={(p) => { setLoc({ ...loc, ...p }); setErrors({ ...errors, ...Object.fromEntries(Object.keys(p).map((k) => [k, ''])) }) }} errors={errors} meta={meta} />
        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="photos">Photos (optional, up to 3)</label>
          <input id="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => onFiles(e.target.files)} />
          {errors.files && <div className="error-text">{errors.files}</div>}
          {files.length > 0 && <label className="check" style={{ marginTop: 8 }}><input type="checkbox" checked={publicPhoto} onChange={(e) => setPublicPhoto(e.target.checked)} /><span>Allow these photos to be shown publicly once the report is verified. Photos are private unless you tick this. Avoid faces and number plates.</span></label>}
        </div>
        <div className="row"><button className="btn primary" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit'}</button><button className="btn" type="button" onClick={() => nav('/home')}>Cancel</button></div>
      </form>
    </div>
  )
}
