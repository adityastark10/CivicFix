const bcrypt = require('bcryptjs')
const access = require('../policies/access')
const { forbidden, notFound, invalid, conflict } = require('../lib/errors')

function createAdminService({ repos, config, cache }) {
  const audit = (actor, action, entityType, entityId, detail) => repos.audit.log({ actorId: actor.id, action, entityType, entityId, detail })

  function listUsers(actor) {
    if (!access.canManageUsers(actor)) throw forbidden()
    return repos.users.list(access.isSuperAdmin(actor) ? {} : { departmentId: actor.department_id })
      .filter((u) => access.isSuperAdmin(actor) || u.role !== 'citizen')
      .map((u) => ({ id: u.id, fullName: u.full_name, phone: u.phone, email: u.email, role: u.role, departmentId: u.department_id, departmentName: u.department_name, active: !!u.active, createdAt: u.created_at }))
  }

  async function createStaff(actor, input) {
    if (!access.canManageUsers(actor)) throw forbidden()
    if (!access.allowedRolesToCreate(actor).includes(input.role)) throw forbidden('You cannot create users with that role.')
    const departmentId = access.isSuperAdmin(actor) ? input.departmentId : actor.department_id
    if (input.role !== 'super_admin' && (!departmentId || !repos.meta.departmentById(departmentId))) throw invalid('Choose a department.', { departmentId: 'Choose a department.' })
    const errors = {}
    if (repos.users.findByPhone(input.phone)) errors.phone = 'An account with this phone number already exists.'
    if (input.email && repos.users.findByEmail(input.email)) errors.email = 'An account with this email already exists.'
    if (Object.keys(errors).length) throw invalid('Could not create the user.', errors)
    const id = repos.users.insert({
      fullName: input.fullName, phone: input.phone, email: input.email ?? null,
      passwordHash: await bcrypt.hash(input.password, config.bcryptRounds), role: input.role,
      departmentId: input.role === 'super_admin' ? null : departmentId,
    })
    audit(actor, 'user.created', 'user', id, { role: input.role, departmentId })
    return { id }
  }

  function updateUser(actor, id, patch) {
    const target = repos.users.findById(id)
    if (!target || target.role === 'citizen' && !access.isSuperAdmin(actor)) throw notFound('User not found.')
    if (!access.canManageTargetUser(actor, target)) throw forbidden('You cannot modify this user.')
    if (target.id === actor.id) throw forbidden('You cannot change your own role or status.')
    if (patch.role && !access.allowedRolesToCreate(actor).includes(patch.role)) throw forbidden('You cannot assign that role.')
    const change = { ...patch }
    if (!access.isSuperAdmin(actor)) delete change.departmentId
    if (change.role === 'super_admin') change.departmentId = null
    const finalRole = change.role || target.role
    const finalDept = change.departmentId !== undefined ? change.departmentId : target.department_id
    if (finalRole !== 'super_admin' && finalRole !== 'citizen' && !finalDept) throw invalid('Staff must belong to a department.', { departmentId: 'Choose a department.' })
    repos.users.update(id, change)
    // Role/department/disable changes take effect immediately: drop existing sessions.
    if (change.role || change.departmentId !== undefined || change.active === false) repos.sessions.deleteForUser(id)
    audit(actor, 'user.updated', 'user', id, change)
    cache.invalidateAll()
    return { ok: true }
  }

  function createCategory(actor, input) {
    if (!access.isSuperAdmin(actor)) throw forbidden()
    if (!repos.meta.departmentById(input.departmentId)) throw invalid('Choose a department.', { departmentId: 'Choose a department.' })
    if (input.parentId) {
      const p = repos.meta.categoryById(input.parentId)
      if (!p || p.kind !== input.kind || p.parent_id) throw invalid('Invalid parent category.', { parentId: 'Choose a top-level category of the same type.' })
    }
    try {
      const id = repos.meta.insertCategory(input)
      audit(actor, 'category.created', 'category', id, { code: input.code })
      cache.invalidateAll()
      return { id }
    } catch (e) {
      if (String(e.code).startsWith('SQLITE_CONSTRAINT')) throw conflict('A category with this code already exists.')
      throw e
    }
  }

  function updateCategory(actor, id, patch) {
    if (!access.isSuperAdmin(actor)) throw forbidden()
    if (!repos.meta.categoryById(id)) throw notFound('Category not found.')
    if (patch.departmentId && !repos.meta.departmentById(patch.departmentId)) throw invalid('Choose a department.', { departmentId: 'Choose a department.' })
    repos.meta.updateCategory(id, patch)
    audit(actor, 'category.updated', 'category', id, patch)
    cache.invalidateAll()
    return { ok: true }
  }

  function auditLogs(actor, { limit, offset }) {
    if (!access.isSuperAdmin(actor)) throw forbidden()
    return repos.audit.list({ limit, offset }).map((a) => ({ id: a.id, action: a.action, entityType: a.entity_type, entityId: a.entity_id, actor: a.actor_name, detail: a.detail ? JSON.parse(a.detail) : null, at: a.created_at }))
  }

  const listJobs = (actor, status) => { if (!access.isSuperAdmin(actor)) throw forbidden(); return repos.jobs.list(status) }
  function retryJob(actor, id) {
    if (!access.isSuperAdmin(actor)) throw forbidden()
    const job = repos.jobs.find(id)
    if (!job) throw notFound('Job not found.')
    if (job.status !== 'failed') throw conflict('Only failed jobs can be retried.')
    repos.jobs.retry(id)
    audit(actor, 'notification_job.retried', 'notification_job', id)
    return { ok: true }
  }

  return { listUsers, createStaff, updateUser, createCategory, updateCategory, auditLogs, listJobs, retryJob }
}
module.exports = { createAdminService }
