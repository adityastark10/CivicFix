// Seeds reference data (always) and, with --demo, clearly-labelled SAMPLE data for local demos.
// Demo records are flagged is_demo = 1 and the UI shows a banner; they are never real municipal data.
const bcrypt = require('bcryptjs')
const { config } = require('../src/config')
const { openDatabase } = require('../src/db/connection')
const { seedReference } = require('../src/db/seedReference')
const { issueWorkflow, facilityWorkflow } = require('../src/services/workflows')

const db = openDatabase(config.databasePath)
seedReference(db)
if (!process.argv.includes('--demo')) { console.log('Reference data seeded.'); process.exit(0) }
if (config.isProduction) { console.error('Refusing to load demo data in production.'); process.exit(1) }

const DEMO_PASSWORD = 'Demo@12345'          // LOCAL DEMO ONLY
const hash = bcrypt.hashSync(DEMO_PASSWORD, 10)
const iso = (d) => d.toISOString()
let seed = 42; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
const pick = (a) => a[Math.floor(rnd() * a.length)]
const dept = (c) => db.prepare('SELECT id FROM departments WHERE code = ?').get(c).id
const exists = (phone) => db.prepare('SELECT id FROM users WHERE phone = ?').get(phone)
const addUser = (name, phone, role, deptCode) => {
  const ex = exists(phone); if (ex) return ex.id
  return Number(db.prepare(`INSERT INTO users (full_name, phone, password_hash, role, department_id, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)`)
    .run(name, phone, hash, role, deptCode ? dept(deptCode) : null, iso(new Date())).lastInsertRowid)
}

const citizens = [addUser('Demo Citizen One', '9000000001', 'citizen'), addUser('Demo Citizen Two', '9000000002', 'citizen'), addUser('Demo Citizen Three', '9000000003', 'citizen')]
const officers = {}
for (const [code] of [['ROADS'], ['SANITATION'], ['ELECTRICAL'], ['WATER'], ['PARKS'], ['TRAFFIC'], ['PLANNING']]) {
  officers[code] = addUser(`Demo Officer (${code})`, `91000000${String(Object.keys(officers).length + 1).padStart(2, '0')}`, 'officer', code)
}
addUser('Demo Roads Admin', '9100000090', 'dept_admin', 'ROADS')
addUser('Demo Super Admin', '9100000099', 'super_admin', null)

if (db.prepare('SELECT COUNT(*) n FROM issues WHERE is_demo = 1').get().n > 0) { console.log('Demo data already present.'); process.exit(0) }

const localities = db.prepare('SELECT * FROM localities').all()
const issueCats = db.prepare("SELECT c.*, d.code AS dept_code FROM categories c JOIN departments d ON d.id = c.department_id WHERE c.kind = 'issue' AND c.parent_id IS NOT NULL").all()
const facCats = db.prepare("SELECT c.*, d.code AS dept_code FROM categories c JOIN departments d ON d.id = c.department_id WHERE c.kind = 'facility'").all()
const ISSUE_PATHS = [['submitted'], ['submitted', 'under_review'], ['submitted', 'under_review', 'needs_information'], ['submitted', 'under_review', 'verified'],
  ['submitted', 'under_review', 'verified', 'in_progress'], ['submitted', 'under_review', 'verified', 'in_progress'], ['submitted', 'under_review', 'verified', 'in_progress', 'resolved'],
  ['submitted', 'under_review', 'verified', 'in_progress', 'resolved'], ['submitted', 'under_review', 'verified', 'in_progress', 'resolved', 'closed'],
  ['submitted', 'under_review', 'verified', 'in_progress', 'resolved', 'closed'], ['submitted', 'under_review', 'rejected'],
  ['submitted', 'under_review', 'verified', 'in_progress', 'resolved', 'reopened']]
const FAC_PATHS = [['submitted'], ['submitted', 'under_review'], ['submitted', 'under_review', 'approved'], ['submitted', 'under_review', 'approved', 'scheduled'],
  ['submitted', 'under_review', 'approved', 'scheduled', 'in_progress'], ['submitted', 'under_review', 'approved', 'scheduled', 'in_progress', 'implemented'],
  ['submitted', 'under_review', 'rejected'], ['submitted', 'under_review', 'deferred'], ['submitted', 'under_review', 'needs_information']]
const TITLES = { issue: ['Large pothole', 'Streetlight not working', 'Garbage overflowing', 'Drain blocked after rain', 'Broken park bench', 'Faded zebra crossing', 'Water leakage on road', 'Open manhole cover'],
  facility: ['Need a streetlight on this lane', 'Public dustbin required', 'Drinking water point requested', 'Footpath needed near school', 'Bus shelter requested', 'Community space request'] }

function build(kind, wf, paths, cats, i) {
  const cat = pick(cats), loc = pick(localities), path = pick(paths)
  const created = new Date(Date.now() - (5 + rnd() * 85) * 86_400_000)
  const lat = loc.latitude + (rnd() - 0.5) * 0.018, lng = loc.longitude + (rnd() - 0.5) * 0.018
  const table = kind === 'issue' ? 'issues' : 'facility_requests'
  const histTable = kind === 'issue' ? 'issue_status_history' : 'facility_request_status_history'
  const fk = kind === 'issue' ? 'issue_id' : 'facility_request_id'
  const status = path[path.length - 1]
  const deptId = cat.department_id, officer = officers[cat.dept_code]
  let t = created.getTime(); const times = {}
  const cols = { citizen_id: pick(citizens), category_id: cat.id, department_id: deptId, title: `${pick(TITLES[kind])} (sample)`,
    description: 'SAMPLE DATA: generated for demonstration only. This is not a real report.', status, locality_id: loc.id,
    location_text: `Sample location near ${loc.name}`, landmark: `${loc.name} landmark`, latitude: lat, longitude: lng, location_source: 'map',
    is_demo: 1, created_at: iso(created), updated_at: iso(created) }
  if (kind === 'issue') { cols.priority = pick(['normal', 'normal', 'high', 'low']); cols.due_at = iso(new Date(created.getTime() + cat.sla_days * 86_400_000)) } else cols.benefit = 'SAMPLE DATA: expected community benefit.'
  const keys = Object.keys(cols)
  const id = Number(db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => cols[k])).lastInsertRowid)
  db.prepare(`UPDATE ${table} SET reference = ? WHERE id = ?`).run(`${kind === 'issue' ? 'CF-ISS' : 'CF-FAC'}-${String(id).padStart(6, '0')}`, id)
  path.forEach((st, idx) => {
    if (idx > 0) t += (3 + rnd() * 60) * 3_600_000
    times[st] = iso(new Date(Math.min(t, Date.now() - 3_600_000)))
    const reason = ['rejected', 'deferred', 'needs_information'].includes(st) ? 'SAMPLE reason shown to the citizen.' : null
    db.prepare(`INSERT INTO ${histTable} (${fk}, from_status, to_status, actor_id, reason, visibility, created_at) VALUES (?, ?, ?, ?, ?, 'public', ?)`)
      .run(id, idx ? path[idx - 1] : null, st, idx === 0 ? cols.citizen_id : officer, reason, times[st])
  })
  const patch = { updated_at: times[status] }
  if (times.under_review) patch.first_reviewed_at = times.under_review
  if (['verified', 'approved', 'in_progress'].includes(status) || path.includes('verified')) patch.assigned_to = officer
  if (kind === 'issue') { if (times.resolved && !path.includes('reopened')) patch.resolved_at = times.resolved; if (times.closed) patch.closed_at = times.closed }
  else {
    if (times.approved) { patch.decided_at = times.approved } if (times.rejected || times.deferred) { patch.decided_at = times.rejected || times.deferred; patch.decision_reason = 'SAMPLE reason shown to the citizen.' }
    if (times.scheduled) patch.scheduled_for = iso(new Date(Date.now() + 14 * 86_400_000)).slice(0, 10)
    if (times.implemented) patch.implemented_at = times.implemented
  }
  const ks = Object.keys(patch)
  db.prepare(`UPDATE ${table} SET ${ks.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...ks.map((k) => patch[k]), id)
}
db.transaction(() => {
  for (let i = 0; i < 60; i += 1) build('issue', issueWorkflow, ISSUE_PATHS, issueCats, i)
  for (let i = 0; i < 24; i += 1) build('facility', facilityWorkflow, FAC_PATHS, facCats, i)
})()
console.log('Demo data loaded: 60 sample issues, 24 sample facility requests.')
console.log('Demo logins (LOCAL ONLY): citizen 9000000001 | officer 9100000001 (Roads) | dept admin 9100000090 | super admin 9100000099')
console.log(`Demo password: ${DEMO_PASSWORD}`)
