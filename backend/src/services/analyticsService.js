// Metrics computed from persisted records only, scoped by role, cached with a short TTL and
// invalidated on every write. Every number has a definition (returned in `definitions`) so no
// ambiguous "pending" count is ever shown.
const access = require('../policies/access')
const { issueWorkflow, facilityWorkflow } = require('./workflows')
const { forbidden } = require('../lib/errors')

const DEFINITIONS = {
  'issues.awaitingReview': 'Issue reports with status Submitted or Under review (not yet verified).',
  'issues.needsInformation': 'Issue reports waiting for the citizen to provide information.',
  'issues.verifiedNotStarted': 'Verified / assigned issue reports where work has not started.',
  'issues.inProgress': 'Issue reports with status In progress.',
  'issues.resolved': 'Issue reports with status Resolved or Closed (work completed).',
  'issues.reopened': 'Issue reports reopened after resolution.',
  'issues.rejected': 'Issue reports rejected with a reason.',
  'issues.duplicate': 'Issue reports marked as duplicates of another report.',
  'issues.overdue': 'Open issue reports (Submitted to In progress, or Reopened) whose service-level due date has passed.',
  'issues.resolutionRate': 'Resolved or Closed issue reports divided by all issue reports in the period excluding Rejected and Duplicate.',
  'issues.avgHoursToFirstReview': 'Average hours from submission to first moving to Under review, over reports that were reviewed.',
  'issues.avgHoursToResolution': 'Average hours from submission to Resolved, over reports currently resolved or closed.',
  'facilities.awaitingSanction': 'Facility requests with status Submitted or Under review: no sanction decision yet.',
  'facilities.needsInformation': 'Facility requests waiting for the citizen to provide information.',
  'facilities.approvedNotStarted': 'Approved facility requests that are not yet scheduled or started. Approval does not mean funded.',
  'facilities.scheduledOrInProgress': 'Facility requests with status Scheduled or Work in progress.',
  'facilities.implemented': 'Facility requests Implemented or Closed after implementation.',
  'facilities.rejected': 'Facility requests rejected, each with a citizen-visible reason.',
  'facilities.deferred': 'Facility requests deferred, each with a citizen-visible reason.',
}

function createAnalyticsService({ db, cache }) {
  const sum = (m, keys) => keys.reduce((n, k) => n + (m[k] || 0), 0)

  function whereFor(user, f, table) {
    const where = ['1 = 1']; const params = []
    if (!access.isSuperAdmin(user)) { where.push('r.department_id = ?'); params.push(user.department_id) }
    else if (f.departmentId) { where.push('r.department_id = ?'); params.push(f.departmentId) }
    if (f.localityId) { where.push('r.locality_id = ?'); params.push(f.localityId) }
    if (f.from) { where.push('r.created_at >= ?'); params.push(`${f.from}T00:00:00.000Z`) }
    if (f.to) { where.push('r.created_at <= ?'); params.push(`${f.to}T23:59:59.999Z`) }
    return { sql: where.join(' AND '), params, table }
  }

  function statusCounts(table, w) {
    const rows = db.prepare(`SELECT r.status, COUNT(*) n FROM ${table} r WHERE ${w.sql} GROUP BY r.status`).all(...w.params)
    return Object.fromEntries(rows.map((r) => [r.status, r.n]))
  }

  function byCategory(table, w) {
    return db.prepare(`SELECT COALESCE(p.name, c.name) AS name, COUNT(*) AS count FROM ${table} r
      JOIN categories c ON c.id = r.category_id LEFT JOIN categories p ON p.id = c.parent_id
      WHERE ${w.sql} GROUP BY COALESCE(p.id, c.id) ORDER BY count DESC`).all(...w.params)
  }
  function byLocality(table, w) {
    return db.prepare(`SELECT l.name AS name, l.city AS city, COUNT(*) AS count FROM ${table} r JOIN localities l ON l.id = r.locality_id
      WHERE ${w.sql} GROUP BY l.id ORDER BY count DESC`).all(...w.params)
  }

  function monthly(user, f) {
    const wi = whereFor(user, f); const wf = whereFor(user, f)
    const months = new Map()
    const bump = (m, key, n) => { if (!m) return; if (!months.has(m)) months.set(m, { month: m, issuesSubmitted: 0, issuesResolved: 0, facilitiesSubmitted: 0, facilitiesImplemented: 0 }); months.get(m)[key] += n }
    for (const r of db.prepare(`SELECT substr(r.created_at,1,7) m, COUNT(*) n FROM issues r WHERE ${wi.sql} GROUP BY m`).all(...wi.params)) bump(r.m, 'issuesSubmitted', r.n)
    for (const r of db.prepare(`SELECT substr(r.resolved_at,1,7) m, COUNT(*) n FROM issues r WHERE ${wi.sql} AND r.resolved_at IS NOT NULL GROUP BY m`).all(...wi.params)) bump(r.m, 'issuesResolved', r.n)
    for (const r of db.prepare(`SELECT substr(r.created_at,1,7) m, COUNT(*) n FROM facility_requests r WHERE ${wf.sql} GROUP BY m`).all(...wf.params)) bump(r.m, 'facilitiesSubmitted', r.n)
    for (const r of db.prepare(`SELECT substr(r.implemented_at,1,7) m, COUNT(*) n FROM facility_requests r WHERE ${wf.sql} AND r.implemented_at IS NOT NULL GROUP BY m`).all(...wf.params)) bump(r.m, 'facilitiesImplemented', r.n)
    return [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-12)
  }

  function departmentWorkload(user, f) {
    const depts = db.prepare('SELECT id, name FROM departments ORDER BY name').all()
      .filter((d) => access.isSuperAdmin(user) || d.id === user.department_id)
    const active = issueWorkflow.activeStatuses; const marks = active.map(() => '?').join(',')
    const now = new Date().toISOString()
    return depts.map((d) => {
      const one = (sql, ...p) => db.prepare(sql).get(...p).n
      const issuesOpen = one(`SELECT COUNT(*) n FROM issues WHERE department_id = ? AND status IN (${marks})`, d.id, ...active)
      const issuesOverdue = one(`SELECT COUNT(*) n FROM issues WHERE department_id = ? AND due_at < ? AND status IN (${marks})`, d.id, now, ...active)
      const issuesResolved = one(`SELECT COUNT(*) n FROM issues WHERE department_id = ? AND status IN ('resolved','closed')`, d.id)
      const facilitiesAwaiting = one(`SELECT COUNT(*) n FROM facility_requests WHERE department_id = ? AND status IN ('submitted','under_review')`, d.id)
      const facilitiesImplemented = one(`SELECT COUNT(*) n FROM facility_requests WHERE department_id = ? AND status IN ('implemented','closed')`, d.id)
      return { departmentId: d.id, name: d.name, issuesOpen, issuesOverdue, issuesResolved, facilitiesAwaiting, facilitiesImplemented }
    })
  }

  function officerWorkload(user) {
    const active = issueWorkflow.activeStatuses
    const where = access.isSuperAdmin(user) ? '' : 'AND u.department_id = ' + Number(user.department_id)
    return db.prepare(`SELECT u.id, u.full_name AS name, d.name AS department,
        (SELECT COUNT(*) FROM issues i WHERE i.assigned_to = u.id AND i.status IN (${active.map(() => '?').join(',')})) AS openIssues,
        (SELECT COUNT(*) FROM facility_requests f WHERE f.assigned_to = u.id AND f.status IN ('submitted','under_review','needs_information','approved','scheduled','in_progress')) AS openFacilities
      FROM users u JOIN departments d ON d.id = u.department_id WHERE u.role IN ('officer','dept_admin') AND u.active = 1 ${where} ORDER BY u.full_name`).all(...active)
  }

  function overview(user, filters) {
    if (!access.isStaff(user)) throw forbidden('Analytics are available to municipal staff.')
    const key = `overview:${user.id}:${user.role}:${user.department_id}:${JSON.stringify(filters)}`
    const hit = cache.get(key)
    if (hit) return { ...hit, cached: true }

    const wi = whereFor(user, filters); const wf = whereFor(user, filters)
    const is = statusCounts('issues', wi); const fs = statusCounts('facility_requests', wf)
    const total = (m) => Object.values(m).reduce((a, b) => a + b, 0)
    const now = new Date().toISOString()
    const active = issueWorkflow.activeStatuses
    const overdue = db.prepare(`SELECT COUNT(*) n FROM issues r WHERE ${wi.sql} AND r.due_at < ? AND r.status IN (${active.map(() => '?').join(',')})`).get(...wi.params, now, ...active).n
    const avg = (col) => db.prepare(`SELECT AVG((julianday(r.${col}) - julianday(r.created_at)) * 24) AS h, COUNT(*) AS n FROM issues r WHERE ${wi.sql} AND r.${col} IS NOT NULL`).get(...wi.params)
    const first = avg('first_reviewed_at'); const res = avg('resolved_at')
    const resolved = sum(is, ['resolved', 'closed'])
    const denominator = total(is) - sum(is, ['rejected', 'duplicate'])
    const reasons = db.prepare(`SELECT r.reference, r.title, r.status, r.decision_reason AS reason, r.decided_at AS decidedAt FROM facility_requests r
      WHERE ${wf.sql} AND r.status IN ('rejected','deferred') ORDER BY r.decided_at DESC LIMIT 10`).all(...wf.params)
    const demo = db.prepare(`SELECT (SELECT COUNT(*) FROM issues r WHERE ${wi.sql} AND r.is_demo = 1) + (SELECT COUNT(*) FROM facility_requests r WHERE ${wf.sql} AND r.is_demo = 1) AS n`).get(...wi.params, ...wf.params).n

    const result = {
      scope: access.isSuperAdmin(user) ? 'platform' : 'department',
      filters,
      containsDemoData: demo > 0,
      issues: {
        total: total(is),
        byStatus: is,
        awaitingReview: sum(is, ['submitted', 'under_review']),
        needsInformation: sum(is, ['needs_information']),
        verifiedNotStarted: sum(is, ['verified']),
        inProgress: sum(is, ['in_progress']),
        resolved,
        reopened: sum(is, ['reopened']),
        rejected: sum(is, ['rejected']),
        duplicate: sum(is, ['duplicate']),
        overdue,
        resolutionRate: denominator > 0 ? { numerator: resolved, denominator, value: Math.round((resolved / denominator) * 1000) / 10 } : null,
        avgHoursToFirstReview: first.n ? { value: Math.round(first.h * 10) / 10, sample: first.n } : null,
        avgHoursToResolution: res.n ? { value: Math.round(res.h * 10) / 10, sample: res.n } : null,
        byCategory: byCategory('issues', wi),
        byLocality: byLocality('issues', wi),
      },
      facilities: {
        total: total(fs),
        byStatus: fs,
        awaitingSanction: sum(fs, ['submitted', 'under_review']),
        needsInformation: sum(fs, ['needs_information']),
        approvedNotStarted: sum(fs, ['approved']),
        scheduledOrInProgress: sum(fs, ['scheduled', 'in_progress']),
        implemented: sum(fs, ['implemented', 'closed']),
        rejected: sum(fs, ['rejected']),
        deferred: sum(fs, ['deferred']),
        rejectedOrDeferredReasons: reasons,
        byCategory: byCategory('facility_requests', wf),
        byLocality: byLocality('facility_requests', wf),
      },
      monthly: monthly(user, filters),
      departments: departmentWorkload(user, filters),
      officers: access.isSuperAdmin(user) || access.isDeptAdmin(user) ? officerWorkload(user) : [],
      definitions: DEFINITIONS,
      generatedAt: now,
    }
    cache.set(key, result)
    return { ...result, cached: false }
  }

  // Counts for the public map. Only publicly visible statuses are counted.
  function publicMapSummary() {
    const key = 'map-summary'
    const hit = cache.get(key)
    if (hit) return hit
    const count = (table, wf) => {
      const marks = wf.publicStatuses.map(() => '?').join(',')
      const rows = db.prepare(`SELECT status, COUNT(*) n FROM ${table} WHERE latitude IS NOT NULL AND status IN (${marks}) GROUP BY status`).all(...wf.publicStatuses)
      return rows.map((r) => ({ status: r.status, label: wf.statuses[r.status], count: r.n }))
    }
    const out = { issues: count('issues', issueWorkflow), facilities: count('facility_requests', facilityWorkflow),
      note: 'Counts include only publicly visible records that have a map location.' }
    cache.set(key, out)
    return out
  }

  return { overview, publicMapSummary }
}
module.exports = { createAnalyticsService }
