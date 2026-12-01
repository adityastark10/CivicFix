// Data access for ONE record domain (issues or facility requests). The two domains get separate
// tables and histories; this factory only avoids copy-pasting identical SQL plumbing.
const { nowIso } = require('../lib/time')

const SORTS = { newest: 'r.created_at DESC, r.id DESC', oldest: 'r.created_at ASC, r.id ASC', updated: 'r.updated_at DESC, r.id DESC' }

// domain: { table, historyTable, historyFk, entityType, refPrefix, insertColumns[], patchColumns[] }
function createRecordRepo(db, domain) {
  const { table, historyTable, historyFk, entityType, refPrefix } = domain

  const SELECT = `SELECT r.*,
      c.name AS category_name, c.code AS category_code,
      COALESCE(p.icon, c.icon) AS category_icon, p.name AS parent_category_name, p.code AS parent_category_code,
      l.name AS locality_name, l.city AS locality_city,
      cu.full_name AS citizen_name, cu.phone AS citizen_phone,
      au.full_name AS assignee_name, d.name AS department_name
    FROM ${table} r
    JOIN categories c ON c.id = r.category_id
    LEFT JOIN categories p ON p.id = c.parent_id
    JOIN localities l ON l.id = r.locality_id
    JOIN users cu ON cu.id = r.citizen_id
    LEFT JOIN users au ON au.id = r.assigned_to
    JOIN departments d ON d.id = r.department_id`

  function insert(fields) {
    const now = nowIso()
    const cols = domain.insertColumns
    const row = { ...fields, created_at: now, updated_at: now }
    const sql = `INSERT INTO ${table} (${cols.join(', ')}, created_at, updated_at) VALUES (${cols.map((c) => '@' + c).join(', ')}, @created_at, @updated_at)`
    const id = Number(db.prepare(sql).run(row).lastInsertRowid)
    db.prepare(`UPDATE ${table} SET reference = ? WHERE id = ?`).run(`${refPrefix}-${String(id).padStart(6, '0')}`, id)
    return id
  }

  const findById = (id) => db.prepare(`${SELECT} WHERE r.id = ?`).get(id)

  function update(id, patch) {
    const allowed = domain.patchColumns
    const sets = []; const params = []
    for (const [k, v] of Object.entries(patch)) {
      if (!allowed.includes(k)) throw new Error(`Column not patchable: ${k}`)
      sets.push(`${k} = ?`); params.push(v)
    }
    sets.push('updated_at = ?'); params.push(nowIso())
    db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...params, id)
  }

  function buildWhere(scope, f) {
    const where = [scope.sql]; const params = [...scope.params]
    if (f.status) { const list = f.status.split(',').map((s) => s.trim()).filter(Boolean); where.push(`r.status IN (${list.map(() => '?').join(',')})`); params.push(...list) }
    if (f.categoryId) { where.push('(r.category_id = ? OR c.parent_id = ?)'); params.push(f.categoryId, f.categoryId) }
    if (f.localityId) { where.push('r.locality_id = ?'); params.push(f.localityId) }
    if (f.departmentId) { where.push('r.department_id = ?'); params.push(f.departmentId) }
    if (f.from) { where.push('r.created_at >= ?'); params.push(`${f.from}T00:00:00.000Z`) }
    if (f.to) { where.push('r.created_at < ?'); params.push(`${f.to}T23:59:59.999Z`) }
    if (f.q) { where.push('(r.title LIKE ? OR r.reference LIKE ?)'); params.push(`%${f.q}%`, `%${f.q}%`) }
    if (f.assignedToUserId) { where.push('r.assigned_to = ?'); params.push(f.assignedToUserId) }
    if (f.unassigned) where.push('r.assigned_to IS NULL')
    if (f.overdueStatuses) { where.push(`r.due_at IS NOT NULL AND r.due_at < ? AND r.status IN (${f.overdueStatuses.map(() => '?').join(',')})`); params.push(nowIso(), ...f.overdueStatuses) }
    if (f.hasCoordinates) where.push('r.latitude IS NOT NULL AND r.longitude IS NOT NULL')
    if (f.publicStatuses) { where.push(`r.status IN (${f.publicStatuses.map(() => '?').join(',')})`); params.push(...f.publicStatuses) }
    return { sql: where.join(' AND '), params }
  }

  function list(scope, filters, { page = 1, pageSize = 20, sort = 'newest', noPaging = false, limit } = {}) {
    const w = buildWhere(scope, filters)
    const from = `FROM ${table} r JOIN categories c ON c.id = r.category_id`
    const total = db.prepare(`SELECT COUNT(*) AS n ${from} WHERE ${w.sql}`).get(...w.params).n
    const order = SORTS[sort] || SORTS.newest
    const paging = noPaging ? `LIMIT ${Number(limit) || 2000}` : `LIMIT ${Number(pageSize)} OFFSET ${(Number(page) - 1) * Number(pageSize)}`
    const rows = db.prepare(`${SELECT} WHERE ${w.sql} ORDER BY ${order} ${paging}`).all(...w.params)
    return { rows, total }
  }

  const addHistory = ({ recordId, from, to, actorId, reason, visibility }) =>
    Number(db.prepare(`INSERT INTO ${historyTable} (${historyFk}, from_status, to_status, actor_id, reason, visibility, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(recordId, from, to, actorId, reason ?? null, visibility, nowIso()).lastInsertRowid)

  const history = (recordId, { includeInternal }) => db.prepare(`SELECT h.id, h.from_status, h.to_status, h.reason, h.visibility, h.created_at,
      u.full_name AS actor_name, u.role AS actor_role
      FROM ${historyTable} h JOIN users u ON u.id = h.actor_id
      WHERE h.${historyFk} = ? ${includeInternal ? '' : "AND h.visibility = 'public'"} ORDER BY h.id`).all(recordId)

  const addAssignment = ({ recordId, assignedTo, assignedBy }) =>
    Number(db.prepare('INSERT INTO assignments (entity_type, entity_id, assigned_to, assigned_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(entityType, recordId, assignedTo, assignedBy, nowIso()).lastInsertRowid)

  const assignments = (recordId) => db.prepare(`SELECT a.id, a.created_at, t.full_name AS assigned_to_name, b.full_name AS assigned_by_name
    FROM assignments a LEFT JOIN users t ON t.id = a.assigned_to JOIN users b ON b.id = a.assigned_by
    WHERE a.entity_type = ? AND a.entity_id = ? ORDER BY a.id`).all(entityType, recordId)

  const addUpdate = ({ recordId, authorId, visibility, body }) =>
    Number(db.prepare('INSERT INTO updates (entity_type, entity_id, author_id, visibility, body, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(entityType, recordId, authorId, visibility, body, nowIso()).lastInsertRowid)

  const updates = (recordId, { includeInternal }) => db.prepare(`SELECT up.id, up.visibility, up.body, up.created_at, u.full_name AS author_name, u.role AS author_role
    FROM updates up JOIN users u ON u.id = up.author_id
    WHERE up.entity_type = ? AND up.entity_id = ? ${includeInternal ? '' : "AND up.visibility = 'public'"} ORDER BY up.id`).all(entityType, recordId)

  const addAttachment = (a) => Number(db.prepare(`INSERT INTO attachments (entity_type, entity_id, uploader_id, original_name, stored_name, mime_type, size_bytes, purpose, is_public, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(entityType, a.recordId, a.uploaderId, a.originalName, a.storedName, a.mimeType, a.sizeBytes, a.purpose, a.isPublic ? 1 : 0, nowIso()).lastInsertRowid)

  const attachments = (recordId) => db.prepare(`SELECT id, original_name, mime_type, size_bytes, purpose, is_public, uploader_id, created_at
    FROM attachments WHERE entity_type = ? AND entity_id = ? ORDER BY id`).all(entityType, recordId)

  const countAttachments = (recordId) => db.prepare('SELECT COUNT(*) AS n FROM attachments WHERE entity_type = ? AND entity_id = ?').get(entityType, recordId).n

  const latestPublicUpdates = (ids) => {
    if (!ids.length) return new Map()
    const marks = ids.map(() => '?').join(',')
    // Latest public free-text update per record, falling back to the latest public status reason.
    const upd = db.prepare(`SELECT entity_id, body, created_at FROM updates WHERE entity_type = ? AND visibility = 'public' AND entity_id IN (${marks}) ORDER BY id`).all(entityType, ...ids)
    const hist = db.prepare(`SELECT ${historyFk} AS entity_id, reason AS body, created_at FROM ${historyTable} WHERE visibility = 'public' AND reason IS NOT NULL AND ${historyFk} IN (${marks}) ORDER BY id`).all(...ids)
    const out = new Map()
    for (const row of [...upd, ...hist].sort((a, b) => a.created_at.localeCompare(b.created_at))) out.set(row.entity_id, row)
    return out
  }

  const publicImages = (ids) => {
    if (!ids.length) return new Map()
    const rows = db.prepare(`SELECT id, entity_id FROM attachments WHERE entity_type = ? AND is_public = 1 AND entity_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(entityType, ...ids)
    const out = new Map()
    for (const r of rows) { if (!out.has(r.entity_id)) out.set(r.entity_id, []); out.get(r.entity_id).push(r.id) }
    return out
  }

  const citizenCounts = (userId) => db.prepare(`SELECT status, COUNT(*) AS n FROM ${table} WHERE citizen_id = ? GROUP BY status`).all(userId)

  return { insert, findById, update, list, addHistory, history, addAssignment, assignments, addUpdate, updates, addAttachment, attachments, countAttachments, latestPublicUpdates, publicImages, citizenCounts, domain }
}

const issueDomain = {
  table: 'issues', historyTable: 'issue_status_history', historyFk: 'issue_id', entityType: 'issue', refPrefix: 'CF-ISS',
  insertColumns: ['citizen_id', 'category_id', 'department_id', 'title', 'description', 'status', 'priority', 'locality_id', 'location_text',
    'landmark', 'latitude', 'longitude', 'location_source', 'due_at', 'is_demo'],
  patchColumns: ['status', 'priority', 'assigned_to', 'duplicate_of', 'first_reviewed_at', 'resolved_at', 'closed_at', 'feedback_rating', 'feedback_comment', 'title', 'description', 'due_at'],
}
const facilityDomain = {
  table: 'facility_requests', historyTable: 'facility_request_status_history', historyFk: 'facility_request_id', entityType: 'facility', refPrefix: 'CF-FAC',
  insertColumns: ['citizen_id', 'category_id', 'department_id', 'title', 'description', 'benefit', 'status', 'locality_id', 'location_text',
    'landmark', 'latitude', 'longitude', 'location_source', 'is_demo'],
  patchColumns: ['status', 'assigned_to', 'decision_reason', 'decided_at', 'scheduled_for', 'first_reviewed_at', 'implemented_at', 'closed_at', 'title', 'description', 'benefit'],
}

module.exports = { createRecordRepo, issueDomain, facilityDomain }
