import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { ApiError } from '../api/client'
import { Field } from '../components/ui'

export function LoginPage() {
  const { user, login } = useAuth(); const nav = useNavigate(); const loc = useLocation() as any
  const [phone, setPhone] = useState(''); const [password, setPassword] = useState('')
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
  if (user) return <Navigate to="/home" replace />
  async function submit(e: FormEvent) {
    e.preventDefault(); setError('')
    if (!/^\d{10}$/.test(phone.replace(/\s/g, ''))) { setError('Enter your 10-digit mobile number.'); return }
    if (!password) { setError('Enter your password.'); return }
    setBusy(true)
    try { await login(phone.replace(/\s/g, ''), password); nav(loc.state?.from || '/home', { replace: true }) }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Sign-in failed.') } finally { setBusy(false) }
  }
  return (
    <div className="auth-wrap card">
      <h1>Sign in</h1>
      <p className="muted">Citizens and municipal staff sign in here. You will be taken to the right workspace.</p>
      {error && <div className="alert error" role="alert">{error}</div>}
      <form onSubmit={submit} noValidate>
        <Field label="Mobile number" htmlFor="phone"><input id="phone" inputMode="numeric" autoComplete="username" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label="Password" htmlFor="password"><input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <button className="btn primary" disabled={busy} type="submit">{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p style={{ marginTop: 16 }}>New to CivicFix? <Link to="/register">Create a citizen account</Link></p>
    </div>
  )
}

export function RegisterPage() {
  const { user, register, meta } = useAuth(); const nav = useNavigate()
  const [f, setF] = useState({ fullName: '', phone: '', email: '', localityId: '', password: '', confirm: '' })
  const [errors, setErrors] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const [general, setGeneral] = useState('')
  if (user) return <Navigate to="/home" replace />
  const set = (k: string, v: string) => { setF({ ...f, [k]: v }); setErrors({ ...errors, [k]: '' }) }
  // Client checks are for usability only; the server validates everything again.
  function validate() {
    const e: Record<string, string> = {}
    if (f.fullName.trim().length < 2) e.fullName = 'Enter your full name.'
    if (!/^\d{10}$/.test(f.phone.replace(/\s/g, ''))) e.phone = 'Enter a valid 10-digit mobile number.'
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) e.email = 'Enter a valid email address.'
    if (f.password.length < 8) e.password = 'Use at least 8 characters.'
    else if (!/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) e.password = 'Include at least one letter and one number.'
    if (f.confirm !== f.password) e.confirm = 'Passwords do not match.'
    return e
  }
  async function submit(ev: FormEvent) {
    ev.preventDefault(); setGeneral('')
    const e = validate(); setErrors(e); if (Object.keys(e).length) return
    setBusy(true)
    try {
      await register({ fullName: f.fullName, phone: f.phone.replace(/\s/g, ''), email: f.email || undefined, password: f.password, localityId: f.localityId || undefined })
      nav('/home', { replace: true })
    } catch (err) {
      if (err instanceof ApiError) { setErrors({ ...err.fieldErrors }); setGeneral(Object.keys(err.fieldErrors).length ? '' : err.message) } else setGeneral('Registration failed.')
    } finally { setBusy(false) }
  }
  return (
    <div className="auth-wrap card">
      <h1>Create your account</h1>
      <p className="muted">We only ask for what we need to follow up on your reports. No national ID numbers.</p>
      {general && <div className="alert error" role="alert">{general}</div>}
      <form onSubmit={submit} noValidate>
        <Field label="Full name *" htmlFor="fullName" error={errors.fullName}><input id="fullName" autoComplete="name" value={f.fullName} onChange={(e) => set('fullName', e.target.value)} aria-invalid={!!errors.fullName} /></Field>
        <Field label="Mobile number *" htmlFor="phone" error={errors.phone} hint="Used to sign in. Never shown publicly."><input id="phone" inputMode="numeric" autoComplete="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} aria-invalid={!!errors.phone} /></Field>
        <Field label="Email (optional)" htmlFor="email" error={errors.email}><input id="email" type="email" autoComplete="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Your locality (optional)" htmlFor="localityId" error={errors.localityId}>
          <select id="localityId" value={f.localityId} onChange={(e) => set('localityId', e.target.value)}>
            <option value="">Select…</option>{meta?.localities.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.city})</option>)}
          </select>
        </Field>
        <Field label="Password *" htmlFor="password" error={errors.password} hint="At least 8 characters with a letter and a number."><input id="password" type="password" autoComplete="new-password" value={f.password} onChange={(e) => set('password', e.target.value)} aria-invalid={!!errors.password} /></Field>
        <Field label="Confirm password *" htmlFor="confirm" error={errors.confirm}><input id="confirm" type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => set('confirm', e.target.value)} aria-invalid={!!errors.confirm} /></Field>
        <button className="btn primary" disabled={busy} type="submit">{busy ? 'Creating…' : 'Create account'}</button>
      </form>
      <p style={{ marginTop: 16 }}>Already registered? <Link to="/login">Sign in</Link></p>
    </div>
  )
}
