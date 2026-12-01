const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { setup, issueBody, facilityBody, Client } = require('./helpers')

let t, alice, roads, sanit, superA, deptAdmin
before(async () => {
  t = await setup()
  alice = await t.citizen('9500000001')
  roads = await t.staff('9600000001', 'officer', 'ROADS'); sanit = await t.staff('9600000002', 'officer', 'SANITATION')
  superA = await t.staff('9600000003', 'super_admin'); deptAdmin = await t.staff('9600000004', 'dept_admin', 'ROADS')
})
after(() => t.close())

test('analytics: distinct metrics, defined denominators, scoped by role, citizens refused', async () => {
  const mk = async (over) => (await alice.post('/api/issues', issueBody(t, over))).body
  const [a, b, c, d] = [await mk(), await mk(), await mk(), await mk()]
  await roads.post(`/api/issues/${b.id}/transitions`, { to: 'under_review' }); await roads.post(`/api/issues/${b.id}/transitions`, { to: 'verified' })
  for (const to of ['under_review', 'verified', 'in_progress']) await roads.post(`/api/issues/${c.id}/transitions`, { to })
  for (const to of ['under_review', 'verified', 'in_progress', 'resolved']) await roads.post(`/api/issues/${d.id}/transitions`, { to })
  const f1 = (await alice.post('/api/facility-requests', facilityBody(t))).body
  const f2 = (await alice.post('/api/facility-requests', facilityBody(t))).body
  await sanit.post(`/api/facility-requests/${f2.id}/transitions`, { to: 'under_review' }); await sanit.post(`/api/facility-requests/${f2.id}/transitions`, { to: 'approved' })

  const r = (await roads.get('/api/analytics/overview')).body
  assert.equal(r.scope, 'department')
  assert.equal(r.issues.total, 4)
  assert.equal(r.issues.awaitingReview, 1); assert.equal(r.issues.verifiedNotStarted, 1); assert.equal(r.issues.inProgress, 1); assert.equal(r.issues.resolved, 1)
  assert.deepEqual(r.issues.resolutionRate, { numerator: 1, denominator: 4, value: 25 })
  assert.ok(r.definitions['issues.resolutionRate'].includes('divided by'))
  assert.equal(r.facilities.total, 0, 'roads officer does not see sanitation facility requests')
  const s = (await sanit.get('/api/analytics/overview')).body
  assert.equal(s.facilities.awaitingSanction, 1); assert.equal(s.facilities.approvedNotStarted, 1); assert.equal(s.facilities.scheduledOrInProgress, 0)
  const all = (await superA.get('/api/analytics/overview')).body
  assert.equal(all.scope, 'platform'); assert.equal(all.issues.total, 4); assert.equal(all.facilities.total, 2)
  assert.equal(all.containsDemoData, false)
  assert.equal((await alice.get('/api/analytics/overview')).status, 403)
  assert.equal((await new Client(t.base).get('/api/analytics/overview')).status, 401)
  void a; void f1
})

test('analytics cache is invalidated after relevant writes', async () => {
  const first = (await roads.get('/api/analytics/overview')).body
  assert.equal((await roads.get('/api/analytics/overview')).body.cached, true)
  const rec = (await alice.post('/api/issues', issueBody(t))).body
  const after = (await roads.get('/api/analytics/overview')).body
  assert.equal(after.cached, false); assert.equal(after.issues.total, first.issues.total + 1)
  void rec
})

test('overdue counts only open issues past their due date', async () => {
  const rec = (await alice.post('/api/issues', issueBody(t))).body
  t.db.prepare("UPDATE issues SET due_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(rec.id)
  t.ctx.cache.invalidateAll()
  const o = (await roads.get('/api/analytics/overview')).body
  assert.ok(o.issues.overdue >= 1)
  const list = (await roads.get('/api/issues?overdue=true')).body
  assert.ok(list.data.some((i) => i.id === rec.id && i.overdue))
})

test('notifications: delivery is queued, failures retry then become inspectable, retry never duplicates', async () => {
  let fail = true; const sent = []
  const t2 = await setup({ notifyChannel: async (job) => { if (fail) throw new Error('smtp down'); sent.push(job.dedupe_key) } })
  try {
    const cit = await t2.citizen('9700000001'); const off = await t2.staff('9700000002', 'officer', 'ROADS')
    const adm = await t2.staff('9700000003', 'super_admin')
    const rec = (await cit.post('/api/issues', issueBody(t2))).body
    await off.post(`/api/issues/${rec.id}/transitions`, { to: 'under_review' })
    assert.equal(t2.db.prepare("SELECT COUNT(*) n FROM notification_jobs WHERE status='pending'").get().n, 1)   // request was not blocked
    const r1 = await t2.ctx.notifier.processDue(); assert.equal(r1.failed, 1)
    const job = t2.db.prepare('SELECT * FROM notification_jobs').get()
    assert.equal(job.attempts, 1); assert.equal(job.status, 'pending'); assert.match(job.last_error, /smtp down/)
    t2.db.prepare("UPDATE notification_jobs SET attempts = 4, run_after = '2000-01-01T00:00:00.000Z'").run()
    await t2.ctx.notifier.processDue()
    assert.equal(t2.db.prepare('SELECT status FROM notification_jobs').get().status, 'failed')
    assert.equal((await adm.get('/api/admin/jobs?status=failed')).body.jobs.length, 1)
    assert.equal((await off.get('/api/admin/jobs')).status, 403)
    fail = false
    assert.equal((await adm.post(`/api/admin/jobs/${job.id}/retry`)).status, 200)
    await t2.ctx.notifier.processDue(); await t2.ctx.notifier.processDue()
    assert.equal(t2.db.prepare('SELECT status FROM notification_jobs').get().status, 'done')
    assert.equal((await cit.get('/api/notifications')).body.items.filter((n) => n.kind === 'status_changed').length, 1, 'exactly one in-app notification')
    assert.equal(sent.length, 1)
    const n = (await cit.get('/api/notifications')).body
    assert.equal(n.unread, 1); await cit.post('/api/notifications/read-all'); assert.equal((await cit.get('/api/notifications')).body.unread, 0)
  } finally { t2.close() }
})

test('geocoding failure never blocks submitting with a manual location', async () => {
  const t3 = await setup({ fetch: async () => { throw new Error('network down') }, sleep: async () => {} })
  try {
    const cit = await t3.citizen('9800000001')
    const g = await cit.get('/api/geo/search?q=Behala%20Chowrasta')
    assert.equal(g.status, 503); assert.match(g.body.message, /still type the location/)
    assert.equal((await cit.post('/api/issues', issueBody(t3, { latitude: undefined, longitude: undefined, locationSource: 'manual' }))).status, 201)
    assert.equal((await cit.get('/api/geo/search?q=ab')).status, 422)
  } finally { t3.close() }
})

test('geocoding success path: untrusted provider data is sanitised and cached', async () => {
  let calls = 0
  const t4 = await setup({ sleep: async () => {}, fetch: async () => { calls += 1; return { ok: true, json: async () => ([
    { display_name: 'Behala, Kolkata', lat: '22.5', lon: '88.3' }, { display_name: 'Bad', lat: '999', lon: '1' }, { display_name: '', lat: '1', lon: '1' }]) } } })
  try {
    const cit = await t4.citizen('9800000002')
    const r = await cit.get('/api/geo/search?q=Behala%20Kolkata')
    assert.deepEqual(r.body.results, [{ label: 'Behala, Kolkata', latitude: 22.5, longitude: 88.3 }])
    await cit.get('/api/geo/search?q=behala%20kolkata'); assert.equal(calls, 1)
  } finally { t4.close() }
})

test('admin: role boundaries, dept admins manage only their department officers, sessions revoked on change', async () => {
  const mkStaff = (c, body) => c.post('/api/admin/users', { password: 'Passw0rd1', ...body })
  assert.equal((await mkStaff(roads, { fullName: 'Nope Person', phone: '9900000001', role: 'officer', departmentId: t.dept('ROADS') })).status, 403)
  assert.equal((await mkStaff(deptAdmin, { fullName: 'New Officer', phone: '9900000001', role: 'officer', departmentId: t.dept('SANITATION') })).status, 201)
  const created = t.ctx.repos.users.findByPhone('9900000001')
  assert.equal(created.department_id, t.dept('ROADS'), 'dept admin cannot place staff in another department')
  assert.equal((await mkStaff(deptAdmin, { fullName: 'Sneaky Admin', phone: '9900000002', role: 'super_admin' })).status, 403)
  assert.equal((await mkStaff(deptAdmin, { fullName: 'Sneaky Admin', phone: '9900000002', role: 'dept_admin', departmentId: t.dept('ROADS') })).status, 403)
  assert.equal((await mkStaff(superA, { fullName: 'Second Super', phone: '9900000003', role: 'super_admin' })).status, 201)
  const other = t.makeUser({ fullName: 'Sanit Officer', phone: '9900000004', role: 'officer', departmentId: t.dept('SANITATION') })
  assert.equal((await deptAdmin.patch(`/api/admin/users/${other}`, { active: false })).status, 403)
  assert.equal((await deptAdmin.patch(`/api/admin/users/${deptAdmin.userId}`, { role: 'super_admin' })).status, 403)
  const victim = await t.loginAs('9900000001')
  assert.equal((await deptAdmin.patch(`/api/admin/users/${created.id}`, { active: false })).status, 200)
  assert.equal((await victim.get('/api/auth/me')).status, 401, 'session revoked immediately')
  assert.equal((await mkStaff(superA, { fullName: 'Short Pw', phone: '9900000005', role: 'officer', departmentId: t.dept('ROADS'), password: 'abc' })).status, 422)
  const logs = (await superA.get('/api/admin/audit-logs')).body.logs
  assert.ok(logs.some((l) => l.action === 'user.created') && logs.some((l) => l.action === 'user.updated'))
  assert.equal((await deptAdmin.get('/api/admin/audit-logs')).status, 403)
})

test('admin: categories are configurable data; disabled categories cannot be used', async () => {
  const cats = (await superA.get('/api/admin/categories')).body.categories
  assert.ok(cats.length > 20)
  const made = await superA.post('/api/admin/categories', { kind: 'facility', code: 'public_library', name: 'Public library', departmentId: t.dept('PLANNING'), slaDays: 90 })
  assert.equal(made.status, 201)
  assert.ok((await new Client(t.base).get('/api/meta')).body.facilityCategories.some((c) => c.code === 'public_library'))
  assert.equal((await alice.post('/api/facility-requests', facilityBody(t, { categoryId: made.body.id }))).status, 201)
  await superA.patch(`/api/admin/categories/${made.body.id}`, { active: false })
  assert.equal((await alice.post('/api/facility-requests', facilityBody(t, { categoryId: made.body.id }))).status, 422)
  assert.equal((await roads.post('/api/admin/categories', { kind: 'issue', code: 'x_y_z', name: 'Nope', departmentId: 1 })).status, 403)
})
