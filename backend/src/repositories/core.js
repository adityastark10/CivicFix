// Small repositories for users, sessions, reference data, audit and notification jobs.
const { nowIso } = require('../lib/time')

function createCoreRepos(db) {
  const users = {
    findById: (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id),
    findByPhone: (phone) => db.prepare('SELECT * FROM users WHERE phone = ?').get(phone),
    findByEmail: (email) => db.prepare('SELECT * FROM users WHERE email = ?').get(email),
    insert: (u) => Number(db.prepare(`INSERT INTO users (full_name, phone, email, password_hash, role, department_id, locality_id, active, created_at)
      VALUES (@fullName, @phone, @email, @passwordHash, @role, @departmentId, @localityId, 1, @createdAt)`)
      .run({ email: null, departmentId: null, localityId: null, createdAt: nowIso(), ...u }).lastInsertRowid),
    list: ({ departmentId, role } = {}) => {
      const where = []; const params = []
      if (departmentId) { where.push('u.department_id = ?'); params.push(departmentId) }
      if (role) { where.push('u.role = ?'); params.push(role) }
      return db.prepare(`SELECT u.id, u.full_name, u.phone, u.email, u.role, u.department_id, d.name AS department_name, u.active, u.created_at
        FROM users u LEFT JOIN departments d ON d.id = u.department_id
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY u.role, u.full_name`).all(...params)
    },
    update: (id, patch) => {
      const cols = { role: 'role', departmentId: 'department_id', active: 'active' }
      const sets = []; const params = []
      for (const [k, col] of Object.entries(cols)) {
        if (patch[k] !== undefined) { sets.push(`${col} = ?`); params.push(typeof patch[k] === 'boolean' ? Number(patch[k]) : patch[k]) }
      }
      if (!sets.length) return
      db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params, id)
    },
    assignableStaff: (departmentId) => db.prepare(`SELECT id, full_name, role FROM users
      WHERE active = 1 AND role IN ('officer','dept_admin') AND department_id = ? ORDER BY full_name`).all(departmentId),
  }

  const sessions = {
    insert: (s) => db.prepare('INSERT INTO sessions (id, user_id, csrf_token, created_at, expires_at) VALUES (@id, @userId, @csrfToken, @createdAt, @expiresAt)').run(s),
    find: (id) => db.prepare(`SELECT s.id, s.csrf_token, s.expires_at, u.* , s.id AS session_id
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`).get(id),
    delete: (id) => db.prepare('DELETE FROM sessions WHERE id = ?').run(id),
    deleteForUser: (userId) => db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId),
    purgeExpired: () => db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowIso()),
  }

  const meta = {
    departments: () => db.prepare('SELECT id, code, name FROM departments ORDER BY name').all(),
    localities: () => db.prepare('SELECT id, city, name, latitude, longitude FROM localities ORDER BY city, name').all(),
    categories: (kind, { includeInactive = false } = {}) => db.prepare(`SELECT c.id, c.kind, c.parent_id, c.code, c.name, c.description, c.icon,
      c.department_id, c.sla_days, c.active, c.sort_order FROM categories c
      WHERE (? IS NULL OR c.kind = ?) ${includeInactive ? '' : 'AND c.active = 1'} ORDER BY c.kind, c.sort_order, c.name`).all(kind ?? null, kind ?? null),
    categoryById: (id) => db.prepare(`SELECT c.*, p.icon AS parent_icon, p.name AS parent_name,
      (SELECT COUNT(*) FROM categories k WHERE k.parent_id = c.id AND k.active = 1) AS child_count
      FROM categories c LEFT JOIN categories p ON p.id = c.parent_id WHERE c.id = ?`).get(id),
    localityById: (id) => db.prepare('SELECT * FROM localities WHERE id = ?').get(id),
    insertCategory: (c) => Number(db.prepare(`INSERT INTO categories (kind, parent_id, code, name, icon, department_id, sla_days, sort_order)
      VALUES (@kind, @parentId, @code, @name, @icon, @departmentId, @slaDays, 99)`).run({ parentId: null, ...c }).lastInsertRowid),
    updateCategory: (id, patch) => {
      const cols = { name: 'name', departmentId: 'department_id', slaDays: 'sla_days', active: 'active' }
      const sets = []; const params = []
      for (const [k, col] of Object.entries(cols)) {
        if (patch[k] !== undefined) { sets.push(`${col} = ?`); params.push(typeof patch[k] === 'boolean' ? Number(patch[k]) : patch[k]) }
      }
      if (sets.length) db.prepare(`UPDATE categories SET ${sets.join(', ')} WHERE id = ?`).run(...params, id)
    },
    departmentById: (id) => db.prepare('SELECT * FROM departments WHERE id = ?').get(id),
  }

  const audit = {
    log: ({ actorId = null, action, entityType = null, entityId = null, detail = null }) =>
      db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(actorId, action, entityType, entityId, detail ? JSON.stringify(detail) : null, nowIso()),
    list: ({ limit = 100, offset = 0 } = {}) => db.prepare(`SELECT a.id, a.action, a.entity_type, a.entity_id, a.detail, a.created_at, u.full_name AS actor_name
      FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT ? OFFSET ?`).all(limit, offset),
  }

  const jobs = {
    enqueue: (j) => db.prepare(`INSERT OR IGNORE INTO notification_jobs
      (dedupe_key, user_id, kind, title, body, entity_type, entity_id, status, attempts, run_after, created_at, updated_at)
      VALUES (@dedupeKey, @userId, @kind, @title, @body, @entityType, @entityId, 'pending', 0, @now, @now, @now)`)
      .run({ entityType: null, entityId: null, now: nowIso(), ...j }),
    due: (limit = 20) => db.prepare(`SELECT * FROM notification_jobs WHERE status = 'pending' AND run_after <= ? ORDER BY id LIMIT ?`).all(nowIso(), limit),
    markDone: (id) => db.prepare(`UPDATE notification_jobs SET status = 'done', last_error = NULL, updated_at = ? WHERE id = ?`).run(nowIso(), id),
    markFailedAttempt: (id, error, attempts, runAfter, final) =>
      db.prepare(`UPDATE notification_jobs SET status = ?, attempts = ?, last_error = ?, run_after = ?, updated_at = ? WHERE id = ?`)
        .run(final ? 'failed' : 'pending', attempts, String(error).slice(0, 300), runAfter, nowIso(), id),
    list: (status) => db.prepare(`SELECT id, kind, title, status, attempts, last_error, run_after, created_at FROM notification_jobs
      WHERE (? IS NULL OR status = ?) ORDER BY id DESC LIMIT 100`).all(status ?? null, status ?? null),
    find: (id) => db.prepare('SELECT * FROM notification_jobs WHERE id = ?').get(id),
    retry: (id) => db.prepare(`UPDATE notification_jobs SET status = 'pending', run_after = ?, updated_at = ? WHERE id = ? AND status = 'failed'`).run(nowIso(), nowIso(), id),
    deliverInApp: (j) => db.prepare(`INSERT OR IGNORE INTO notifications (user_id, kind, title, body, entity_type, entity_id, dedupe_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(j.user_id, j.kind, j.title, j.body, j.entity_type, j.entity_id, j.dedupe_key, nowIso()),
  }

  const notifications = {
    forUser: (userId, limit = 50) => db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit),
    unreadCount: (userId) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').get(userId).n,
    markRead: (userId, id) => db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND id = ? AND read_at IS NULL').run(nowIso(), userId, id),
    markAllRead: (userId) => db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(nowIso(), userId),
  }

  return { users, sessions, meta, audit, jobs, notifications }
}

module.exports = { createCoreRepos }
