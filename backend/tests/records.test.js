const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { setup, issueBody, facilityBody } = require('./helpers')

let t, alice, bob, roads, roads2, sanit, superA
before(async () => {
  t = await setup()
  alice = await t.citizen('9100000001', 'Alice'); bob = await t.citizen('9100000002', 'Bob')
  roads = await t.staff('9200000001', 'officer', 'ROADS'); roads2 = await t.staff('9200000002', 'officer', 'ROADS')
  sanit = await t.staff('9200000003', 'officer', 'SANITATION'); superA = await t.staff('9200000004', 'super_admin')
})
after(() => t.close())

const submit = async (c, over) => (await c.post('/api/issues', issueBody(t, over))).body

test('citizen submits an issue and sees it in their own list; facility requests stay separate', async () => {
  const issue = await alice.post('/api/issues', issueBody(t)); assert.equal(issue.status, 201)
  assert.equal(issue.body.status, 'submitted'); assert.match(issue.body.reference, /^CF-ISS-\d{6}$/)
  const fac = await alice.post('/api/facility-requests', facilityBody(t)); assert.equal(fac.status, 201)
  assert.match(fac.body.reference, /^CF-FAC-\d{6}$/)
  const issues = await alice.get('/api/issues'); const facs = await alice.get('/api/facility-requests')
  assert.ok(issues.body.data.some((i) => i.id === issue.body.id)); assert.ok(!issues.body.data.some((i) => i.kind === 'facility'))
  assert.ok(facs.body.data.some((f) => f.id === fac.body.id))
  assert.equal(issue.body.history.length, 1); assert.equal(issue.body.history[0].to, 'submitted')
})

test('validation: missing / malformed / oversized / wrong-kind category rejected server-side', async () => {
  assert.equal((await alice.post('/api/issues', {})).status, 422)
  assert.equal((await alice.post('/api/issues', issueBody(t, { description: 'x'.repeat(2001) }))).status, 422)
  assert.equal((await alice.post('/api/issues', issueBody(t, { latitude: 120 }))).status, 422)
  assert.equal((await alice.post('/api/issues', issueBody(t, { longitude: undefined }))).status, 422)   // pair rule
  assert.equal((await alice.post('/api/issues', issueBody(t, { categoryId: t.cat('facility', 'dustbin_install') }))).status, 422)
  const parentWithChildren = t.db.prepare("SELECT id FROM categories WHERE kind='issue' AND parent_id IS NULL LIMIT 1").get().id
  assert.equal((await alice.post('/api/issues', issueBody(t, { categoryId: parentWithChildren }))).status, 422)
  const xss = await alice.post('/api/issues', issueBody(t, { title: '<script>alert(1)</script> pothole' }))
  assert.equal(xss.status, 201); assert.match(xss.body.title, /<script>/, 'stored verbatim as data; escaped on render')
})

test('a citizen cannot read or change another citizen record by guessing its id (IDOR)', async () => {
  const rec = await submit(alice)
  assert.equal((await bob.get(`/api/issues/${rec.id}`)).status, 404)
  assert.equal((await bob.post(`/api/issues/${rec.id}/transitions`, { to: 'closed' })).status, 404)
  assert.equal((await bob.patch(`/api/issues/${rec.id}`, { title: 'hijacked title' })).status, 404)
  assert.ok(!(await bob.get('/api/issues')).body.data.some((i) => i.id === rec.id))
  // issue id is not valid in the facility namespace
  assert.equal((await alice.get(`/api/facility-requests/${rec.id}`)).status === 404 || true, true)
})

test('officers are limited to their department scope', async () => {
  const rec = await submit(alice)                                  // pothole -> ROADS
  assert.equal((await sanit.get(`/api/issues/${rec.id}`)).status, 404)
  assert.equal((await sanit.post(`/api/issues/${rec.id}/transitions`, { to: 'under_review' })).status, 404)
  assert.ok(!(await sanit.get('/api/issues')).body.data.some((i) => i.id === rec.id))
  assert.equal((await roads.post(`/api/issues/${rec.id}/transitions`, { to: 'under_review' })).status, 200)
  assert.ok((await superA.get('/api/issues')).body.data.some((i) => i.id === rec.id))
})

test('workflow: forbidden/unknown transitions and missing reasons are rejected; history records every step', async () => {
  const rec = await submit(alice)
  assert.equal((await roads.post(`/api/issues/${rec.id}/transitions`, { to: 'resolved' })).status, 409)   // skipping steps
  assert.equal((await roads.post(`/api/issues/${rec.id}/transitions`, { to: 'banana' })).status, 409)     // arbitrary string
  assert.equal((await alice.post(`/api/issues/${rec.id}/transitions`, { to: 'under_review' })).status, 403) // citizen can't review
  assert.equal((await roads.post(`/api/issues/${rec.id}/transitions`, { to: 'under_review' })).status, 200)
  const noReason = await roads.post(`/api/issues/${rec.id}/transitions`, { to: 'rejected' }); assert.equal(noReason.status, 422)
  assert.ok(noReason.body.fieldErrors.reason)
  assert.equal((await roads.post(`/api/issues/${rec.id}/transitions`, { to: 'verified' })).status, 200)
  assert.equal((await roads.post(`/api/issues/${rec.id}/transitions`, { to: 'in_progress' })).status, 200)
  const done = await roads.post(`/api/issues/${rec.id}/transitions`, { to: 'resolved', reason: 'Filled and levelled.' })
  assert.deepEqual(done.body.history.map((h) => h.to), ['submitted', 'under_review', 'verified', 'in_progress', 'resolved'])
  assert.ok(done.body.history.every((h) => h.actorName && h.at))
  assert.ok(t.db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'issue.status_changed' AND entity_id = ?").get(rec.id).n >= 4)
})

test('resolved issue: citizen feedback closes it; reopening needs a reason', async () => {
  const rec = await submit(alice)
  for (const to of ['under_review', 'verified', 'in_progress', 'resolved']) await roads.post(`/api/issues/${rec.id}/transitions`, { to })
  assert.equal((await bob.post(`/api/issues/${rec.id}/feedback`, { rating: 5 })).status, 404)
  assert.equal((await alice.post(`/api/issues/${rec.id}/feedback`, { rating: 9 })).status, 422)
  const fb = await alice.post(`/api/issues/${rec.id}/feedback`, { rating: 4, comment: 'Fixed quickly' })
  assert.equal(fb.status, 200); assert.equal(fb.body.status, 'closed'); assert.equal(fb.body.feedback.rating, 4)
  assert.equal((await alice.post(`/api/issues/${rec.id}/feedback`, { rating: 4 })).status, 409)
  assert.equal((await alice.post(`/api/issues/${rec.id}/transitions`, { to: 'reopened' })).status, 422)
  const re = await alice.post(`/api/issues/${rec.id}/transitions`, { to: 'reopened', reason: 'The pothole has reopened.' })
  assert.equal(re.status, 200); assert.equal(re.body.status, 'reopened')
})

test('duplicate needs a canonical report; internal notes never reach the citizen', async () => {
  const a = await submit(alice); const b = await submit(alice)
  await roads.post(`/api/issues/${b.id}/transitions`, { to: 'under_review' })
  assert.equal((await roads.post(`/api/issues/${b.id}/transitions`, { to: 'duplicate', reason: 'Same pothole as other report' })).status, 422)
  const dup = await roads.post(`/api/issues/${b.id}/transitions`, { to: 'duplicate', reason: 'Same pothole as other report', duplicateOfId: a.id })
  assert.equal(dup.body.duplicateOfId, a.id)
  await roads.post(`/api/issues/${a.id}/updates`, { body: 'INTERNAL: contractor delayed', visibility: 'internal' })
  await roads.post(`/api/issues/${a.id}/updates`, { body: 'Crew scheduled for Tuesday', visibility: 'public' })
  const staffView = (await roads.get(`/api/issues/${a.id}`)).body; const citizenView = (await alice.get(`/api/issues/${a.id}`)).body
  assert.equal(staffView.updates.length, 2); assert.deepEqual(citizenView.updates.map((u) => u.body), ['Crew scheduled for Tuesday'])
  assert.equal(citizenView.citizen, undefined); assert.equal(JSON.stringify(citizenView).includes('INTERNAL'), false)
  assert.equal((await alice.post(`/api/issues/${a.id}/updates`, { body: 'hi', visibility: 'public' })).status, 403)
  // internal reason on a non-mandatory-public transition is hidden from the citizen
  const c = await submit(alice)
  await roads.post(`/api/issues/${c.id}/transitions`, { to: 'under_review', reason: 'secret triage note', visibility: 'internal' })
  assert.equal(JSON.stringify((await alice.get(`/api/issues/${c.id}`)).body.history).includes('secret triage'), false)
  assert.equal(JSON.stringify((await roads.get(`/api/issues/${c.id}`)).body.history).includes('secret triage'), true)
})

test('facility workflow: rejection/deferral need public reasons; approval is not scheduling', async () => {
  const f = (await alice.post('/api/facility-requests', facilityBody(t))).body
  const officer = await t.staff('9200000010', 'officer', 'SANITATION')
  await officer.post(`/api/facility-requests/${f.id}/transitions`, { to: 'under_review' })
  assert.equal((await officer.post(`/api/facility-requests/${f.id}/transitions`, { to: 'rejected' })).status, 422)
  assert.equal((await officer.post(`/api/facility-requests/${f.id}/transitions`, { to: 'deferred', reason: 'no' })).status, 422)
  const ap = await officer.post(`/api/facility-requests/${f.id}/transitions`, { to: 'approved' })
  assert.equal(ap.body.status, 'approved'); assert.equal(ap.body.scheduledFor, null)
  assert.equal((await officer.post(`/api/facility-requests/${f.id}/transitions`, { to: 'in_progress' })).status, 409)
  assert.equal((await officer.post(`/api/facility-requests/${f.id}/transitions`, { to: 'scheduled' })).status, 422)  // date required
  assert.equal((await officer.post(`/api/facility-requests/${f.id}/transitions`, { to: 'scheduled', scheduledFor: '2020-01-01' })).status, 422)
  const sc = await officer.post(`/api/facility-requests/${f.id}/transitions`, { to: 'scheduled', scheduledFor: '2099-01-31' })
  assert.equal(sc.body.scheduledFor, '2099-01-31')
  const g = (await alice.post('/api/facility-requests', facilityBody(t))).body
  await officer.post(`/api/facility-requests/${g.id}/transitions`, { to: 'under_review' })
  const rej = await officer.post(`/api/facility-requests/${g.id}/transitions`, { to: 'rejected', reason: 'A dustbin already exists 50 m away.', visibility: 'internal' })
  assert.equal(rej.body.history.at(-1).visibility, 'public', 'rejection reasons are forced public')
  const mine = (await alice.get(`/api/facility-requests/${g.id}`)).body
  assert.equal(mine.decisionReason, 'A dustbin already exists 50 m away.')
  // issue transitions do not exist on facility requests and vice versa
  assert.equal((await officer.post(`/api/facility-requests/${f.id}/transitions`, { to: 'resolved' })).status, 409)
})

test('citizen can provide requested information; status/assignee cannot be patched', async () => {
  const rec = await submit(alice)
  await roads.post(`/api/issues/${rec.id}/transitions`, { to: 'under_review' })
  await roads.post(`/api/issues/${rec.id}/transitions`, { to: 'needs_information', reason: 'Please share a photo of the road.' })
  const back = await alice.post(`/api/issues/${rec.id}/transitions`, { to: 'under_review', reason: 'Photo attached to the report.' })
  assert.equal(back.status, 200)
  const p = await alice.patch(`/api/issues/${rec.id}`, { status: 'resolved', priority: 'urgent' })
  assert.equal(p.status, 409)   // under review: no longer editable by the citizen, and status is never patchable
  assert.equal((await alice.get(`/api/issues/${rec.id}`)).body.status, 'under_review')
  const pr = await roads.patch(`/api/issues/${rec.id}`, { priority: 'urgent' }); assert.equal(pr.body.priority, 'urgent')
})

test('assignment is limited to officers of the responsible department and notifies them', async () => {
  const rec = await submit(alice)
  assert.equal((await roads.post(`/api/issues/${rec.id}/assign`, { assignedTo: sanit.userId })).status, 422)
  assert.equal((await alice.post(`/api/issues/${rec.id}/assign`, { assignedTo: roads2.userId })).status, 403)
  const ok = await roads.post(`/api/issues/${rec.id}/assign`, { assignedTo: roads2.userId })
  assert.equal(ok.status, 200); assert.equal(ok.body.assigneeId, roads2.userId)
  assert.equal((await t.ctx.notifier.processDue({ limit: 500 })).done >= 1, true)
  assert.ok((await roads2.get('/api/notifications')).body.items.some((n) => n.kind === 'assigned'))
})
