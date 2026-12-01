const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { setup, issueBody, facilityBody, PNG, Client } = require('./helpers')

let t, alice, bob, roads, anon
before(async () => {
  t = await setup()
  alice = await t.citizen('9300000001', 'Alice Private'); bob = await t.citizen('9300000002', 'Bob')
  roads = await t.staff('9400000001', 'officer', 'ROADS'); anon = new Client(t.base)
})
after(() => t.close())

const advance = async (id, to, c = roads) => c.post(`/api/issues/${id}/transitions`, { to })

test('public map hides unreviewed records and contains no personal or private data', async () => {
  const a = (await alice.post('/api/issues', issueBody(t, { title: 'Public pothole', locationText: '221B SECRET HOME STREET', latitude: 22.498912345, longitude: 88.318812345 }))).body
  const hidden = (await alice.post('/api/issues', issueBody(t, { title: 'Unreviewed report' }))).body
  for (const to of ['under_review', 'verified', 'in_progress']) await advance(a.id, to)
  await roads.post(`/api/issues/${a.id}/updates`, { body: 'INTERNAL budget note', visibility: 'internal' })
  await roads.post(`/api/issues/${a.id}/updates`, { body: 'Repair crew booked', visibility: 'public' })
  const r = await anon.get('/api/map/markers')
  assert.equal(r.status, 200); assert.equal(r.body.view, 'public')
  const m = r.body.issues.find((x) => x.id === a.id)
  assert.ok(m, 'in-progress issue visible'); assert.ok(!r.body.issues.some((x) => x.id === hidden.id), 'submitted issue not public')
  assert.equal(m.latitude, 22.4989); assert.equal(m.longitude, 88.3188)         // rounded
  assert.equal(m.latestUpdate.body, 'Repair crew booked')
  const wire = JSON.stringify(r.body)
  for (const secret of ['9300000001', 'Alice Private', 'SECRET HOME', 'INTERNAL', 'citizen', 'phone', 'password']) assert.equal(wire.includes(secret), false, `leaked: ${secret}`)
  assert.equal(m.canOpen, false)
})

test('private map view: citizens see only their own records, anonymous users are refused', async () => {
  const own = (await bob.post('/api/issues', issueBody(t, { title: 'Bob own report' }))).body
  const mine = (await bob.get('/api/map/markers?view=private')).body
  assert.ok(mine.issues.some((x) => x.id === own.id) && mine.issues.every((x) => x.title !== 'Public pothole'))
  assert.equal((await anon.get('/api/map/markers?view=private')).status, 401)
  const staffView = (await roads.get('/api/map/markers')).body
  assert.equal(staffView.view, 'private'); assert.ok(staffView.issues.length >= 2)
  const sanit = await t.staff('9400000002', 'officer', 'SANITATION')
  assert.equal((await sanit.get('/api/map/markers')).body.issues.length, 0, 'other department sees none of the roads issues')
})

test('map filters work and facility markers are separate', async () => {
  const f = (await alice.post('/api/facility-requests', facilityBody(t))).body
  const san = await t.staff('9400000003', 'officer', 'SANITATION')
  await san.post(`/api/facility-requests/${f.id}/transitions`, { to: 'under_review' })
  await san.post(`/api/facility-requests/${f.id}/transitions`, { to: 'approved' })
  const pub = (await anon.get('/api/map/markers?type=facility')).body
  assert.deepEqual(pub.issues, []); assert.ok(pub.facilities.some((x) => x.id === f.id && x.kind === 'facility'))
  const none = (await anon.get(`/api/map/markers?type=issue&status=resolved`)).body
  assert.equal(none.issues.length, 0)
  assert.equal((await anon.get('/api/map/markers?from=not-a-date')).status, 422)
  const summary = (await anon.get('/api/map/summary')).body
  assert.ok(summary.issues.length && summary.facilities.length)
})

function form(files, extra = {}) {
  const fd = new FormData()
  for (const [name, buf, type] of files) fd.append('files', new Blob([buf], { type }), name)
  for (const [k, v] of Object.entries(extra)) fd.append(k, v)
  return fd
}

test('uploads: real content is verified; fake images, other types and oversize files are rejected', async () => {
  const rec = (await alice.post('/api/issues', issueBody(t))).body
  const fake = await alice.req('POST', `/api/issues/${rec.id}/attachments`, form([['evil.png', Buffer.from('<?php echo 1; ?> not an image at all'), 'image/png']]))
  assert.equal(fake.status, 422)
  const svg = await alice.req('POST', `/api/issues/${rec.id}/attachments`, form([['x.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), 'image/svg+xml']]))
  assert.equal(svg.status, 422)
  const big = await alice.req('POST', `/api/issues/${rec.id}/attachments`, form([['big.png', Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]), 'image/png']]))
  assert.equal(big.status, 413)
  assert.equal(t.db.prepare('SELECT COUNT(*) n FROM attachments WHERE entity_id = ?').get(rec.id).n, 0)
  const ok = await alice.req('POST', `/api/issues/${rec.id}/attachments`, form([['photo.jpg', PNG, 'image/jpeg']]))   // lying extension: PNG bytes
  assert.equal(ok.status, 201)
  const att = t.db.prepare('SELECT * FROM attachments WHERE id = ?').get(ok.body.attachmentIds[0])
  assert.equal(att.mime_type, 'image/png'); assert.match(att.stored_name, /^[0-9a-f-]{36}\.png$/)
})

test('attachment access: private to owner/staff in scope; public only when marked public and the record is public', async () => {
  const rec = (await alice.post('/api/issues', issueBody(t))).body
  const priv = (await alice.req('POST', `/api/issues/${rec.id}/attachments`, form([['p.png', PNG, 'image/png']]))).body.attachmentIds[0]
  const pub = (await alice.req('POST', `/api/issues/${rec.id}/attachments`, form([['q.png', PNG, 'image/png']], { isPublic: 'true' }))).body.attachmentIds[0]
  const url = (id) => `/api/attachments/${id}`
  assert.equal((await alice.req('GET', url(priv), undefined, { raw: true })).status, 200)
  assert.equal((await roads.req('GET', url(priv), undefined, { raw: true })).status, 200)
  assert.equal((await bob.get(url(priv))).status, 404); assert.equal((await anon.get(url(priv))).status, 404)
  assert.equal((await anon.get(url(pub))).status, 404, 'public image of a not-yet-public record stays hidden')
  for (const to of ['under_review', 'verified']) await advance(rec.id, to)
  const res = await anon.req('GET', url(pub), undefined, { raw: true })
  assert.equal(res.status, 200); assert.equal(res.headers.get('content-type'), 'image/png')
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.equal((await anon.get(url(priv))).status, 404)
  const marker = (await anon.get('/api/map/markers')).body.issues.find((x) => x.id === rec.id)
  assert.deepEqual(marker.imageIds, [pub])
  // citizens cannot add staff completion evidence; staff can
  assert.equal((await alice.req('POST', `/api/issues/${rec.id}/attachments`, form([['c.png', PNG, 'image/png']], { purpose: 'completion' }))).status, 403)
  assert.equal((await roads.req('POST', `/api/issues/${rec.id}/attachments`, form([['c.png', PNG, 'image/png']], { purpose: 'completion' }))).status, 201)
  assert.equal((await bob.req('POST', `/api/issues/${rec.id}/attachments`, form([['c.png', PNG, 'image/png']]))).status, 404)
})
