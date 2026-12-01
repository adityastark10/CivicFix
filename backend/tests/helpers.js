const bcrypt = require('bcryptjs')
const { buildConfig } = require('../src/config')
const { openDatabase } = require('../src/db/connection')
const { seedReference } = require('../src/db/seedReference')
const { createApp } = require('../src/app')
const fs = require('fs'); const os = require('os'); const path = require('path')

// 1x1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

class Client {
  constructor(base) { this.base = base; this.cookie = null; this.csrf = null }
  async req(method, url, body, { headers = {}, raw } = {}) {
    const h = { ...headers }
    if (this.cookie) h.cookie = this.cookie
    if (this.csrf && method !== 'GET') h['x-csrf-token'] = this.csrf
    let payload = body
    if (body !== undefined && !(body instanceof FormData)) { h['content-type'] = 'application/json'; payload = JSON.stringify(body) }
    const res = await fetch(this.base + url, { method, headers: h, body: payload })
    const set = res.headers.getSetCookie?.() || []
    for (const c of set) { const [pair] = c.split(';'); if (pair.endsWith('=')) this.cookie = null; else this.cookie = pair }
    if (raw) return res
    const text = await res.text()
    let json = null; try { json = JSON.parse(text) } catch { /* not json */ }
    if (json?.csrfToken) this.csrf = json.csrfToken
    return { status: res.status, body: json, text, headers: res.headers }
  }
  get(u) { return this.req('GET', u) }
  post(u, b) { return this.req('POST', u, b ?? {}) }
  patch(u, b) { return this.req('PATCH', u, b) }
}

async function setup(overrides = {}, env = {}) {
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-up-'))
  const config = { ...buildConfig({ NODE_ENV: 'test', RATE_LIMIT_DISABLED: 'true', ...env }), uploadDir }
  const db = openDatabase(':memory:')
  seedReference(db)
  const { app, ctx } = createApp({ config, db, overrides })
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)) })
  const base = `http://127.0.0.1:${server.address().port}`
  const dept = (code) => db.prepare('SELECT id FROM departments WHERE code = ?').get(code).id
  const cat = (kind, code) => db.prepare('SELECT id FROM categories WHERE kind = ? AND code = ?').get(kind, code).id
  const loc = (name) => db.prepare('SELECT id FROM localities WHERE name LIKE ?').get(`%${name}%`).id
  const makeUser = (o) => ctx.repos.users.insert({ passwordHash: bcrypt.hashSync('Passw0rd1', 4), ...o })
  async function loginAs(phone, password = 'Passw0rd1') {
    const c = new Client(base); const r = await c.post('/api/auth/login', { phone, password })
    if (r.status !== 200) throw new Error(`login failed ${r.status} ${r.text}`)
    return c
  }
  async function citizen(phone, name = 'Citizen ' + phone) {
    const c = new Client(base)
    const r = await c.post('/api/auth/register', { fullName: name, phone, password: 'Passw0rd1' })
    if (r.status !== 201) throw new Error(`register failed ${r.text}`)
    c.userId = r.body.user.id
    return c
  }
  const staff = async (phone, role, deptCode) => { const id = makeUser({ fullName: `${role} ${phone}`, phone, role, departmentId: deptCode ? dept(deptCode) : null }); const c = await loginAs(phone); c.userId = id; return c }
  return { config, db, ctx, base, server, dept, cat, loc, makeUser, loginAs, citizen, staff, Client,
    close: () => { server.close(); db.close(); fs.rmSync(uploadDir, { recursive: true, force: true }) } }
}

const issueBody = (t, over = {}) => ({
  categoryId: t.cat('issue', 'pothole'), title: 'Deep pothole near market', description: 'A deep pothole that is dangerous for two-wheelers.',
  localityId: t.loc('Behala'), locationText: '12 Main Road, near the market', landmark: 'Behala Market', latitude: 22.4989, longitude: 88.3188, locationSource: 'map', ...over,
})
const facilityBody = (t, over = {}) => ({
  categoryId: t.cat('facility', 'dustbin_install'), title: 'Public dustbin at bus stop', description: 'There is no dustbin at the bus stop so litter piles up.',
  benefit: 'Keeps the stop clean for hundreds of commuters every day.', localityId: t.loc('Behala'), locationText: 'Bus stop near Behala Chowrasta', latitude: 22.5, longitude: 88.32, ...over,
})
module.exports = { setup, issueBody, facilityBody, PNG, Client }
