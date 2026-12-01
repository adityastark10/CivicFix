const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { setup, Client } = require('./helpers')

let t
before(async () => { t = await setup() })
after(() => t.close())

test('registration validates input on the server and returns field errors', async () => {
  const c = new Client(t.base)
  const r = await c.post('/api/auth/register', { fullName: 'A', phone: '123', password: 'short' })
  assert.equal(r.status, 422)
  assert.ok(r.body.fieldErrors.fullName && r.body.fieldErrors.phone && r.body.fieldErrors.password)
})

test('registration works, password is hashed, duplicates rejected, cookie is HttpOnly', async () => {
  const c = new Client(t.base)
  const r = await c.req('POST', '/api/auth/register', { fullName: 'Asha Roy', phone: '9000000001', password: 'Passw0rd1' }, { raw: true })
  assert.equal(r.status, 201)
  const cookie = r.headers.getSetCookie()[0]
  assert.match(cookie, /HttpOnly/i); assert.match(cookie, /SameSite=Lax/i)
  const row = t.db.prepare('SELECT password_hash FROM users WHERE phone = ?').get('9000000001')
  assert.ok(row.password_hash.startsWith('$2'), 'bcrypt hash')
  assert.notEqual(row.password_hash, 'Passw0rd1')
  const dup = await new Client(t.base).post('/api/auth/register', { fullName: 'Asha Two', phone: '9000000001', password: 'Passw0rd1' })
  assert.equal(dup.status, 422); assert.ok(dup.body.fieldErrors.phone)
})

test('login fails with a generic message; success exposes me; logout invalidates the session', async () => {
  await t.citizen('9000000002')
  const bad = await new Client(t.base).post('/api/auth/login', { phone: '9000000002', password: 'WrongPass1' })
  assert.equal(bad.status, 401)
  const unknown = await new Client(t.base).post('/api/auth/login', { phone: '9111111111', password: 'WrongPass1' })
  assert.equal(unknown.body.message, bad.body.message)
  const c = await t.loginAs('9000000002')
  const me = await c.get('/api/auth/me'); assert.equal(me.status, 200); assert.equal(me.body.user.role, 'citizen')
  assert.equal(me.body.user.passwordHash, undefined)
  const cookieBefore = c.cookie
  await c.post('/api/auth/logout')
  const old = new Client(t.base); old.cookie = cookieBefore
  assert.equal((await old.get('/api/auth/me')).status, 401)
})

test('state-changing requests need the CSRF token and an allowed Origin', async () => {
  const c = await t.citizen('9000000003')
  const saved = c.csrf; c.csrf = null
  const noToken = await c.post('/api/auth/logout'); assert.equal(noToken.status, 403)
  c.csrf = 'wrong-token'
  assert.equal((await c.post('/api/auth/logout')).status, 403)
  c.csrf = saved
  const evil = await c.req('POST', '/api/auth/logout', {}, { headers: { origin: 'https://evil.example' } })
  assert.equal(evil.status, 403)
  assert.equal((await c.post('/api/auth/logout')).status, 200)
})

test('protected endpoints require a session', async () => {
  const c = new Client(t.base)
  for (const url of ['/api/issues', '/api/facility-requests', '/api/dashboard', '/api/analytics/overview', '/api/admin/users']) {
    assert.equal((await c.get(url)).status, 401, url)
  }
})

test('sessions stop working for disabled users and login is blocked', async () => {
  const id = t.makeUser({ fullName: 'Soon Disabled', phone: '9000000004', role: 'officer', departmentId: t.dept('ROADS') })
  const c = await t.loginAs('9000000004')
  t.ctx.repos.users.update(id, { active: false })
  assert.equal((await c.get('/api/auth/me')).status, 401)
  assert.equal((await new Client(t.base).post('/api/auth/login', { phone: '9000000004', password: 'Passw0rd1' })).status, 403)
})
