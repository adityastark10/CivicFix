// Authorization decisions live here and ONLY here, so the role model can evolve without
// touching route handlers. Every function takes the authenticated user (or null) and a record.
//
// Roles: citizen | officer | dept_admin | super_admin
// Scope: officer & dept_admin act within their own department; super_admin acts platform-wide.

const STAFF_ROLES = ['officer', 'dept_admin', 'super_admin']

const isStaff = (user) => !!user && STAFF_ROLES.includes(user.role)
const isCitizen = (user) => !!user && user.role === 'citizen'
const isSuperAdmin = (user) => !!user && user.role === 'super_admin'
const isDeptAdmin = (user) => !!user && user.role === 'dept_admin'

const inStaffScope = (user, record) =>
  isStaff(user) && (isSuperAdmin(user) || record.department_id === user.department_id)

const isOwner = (user, record) => isCitizen(user) && record.citizen_id === user.id

// Can the user see this record at all (private view)? Otherwise callers answer 404, not 403,
// so ids cannot be probed.
const canViewRecord = (user, record) => isOwner(user, record) || inStaffScope(user, record)

// Which side of a transition is the user acting as, for this record? null = not allowed at all.
function actorKind(user, record) {
  if (isOwner(user, record)) return 'citizen'
  if (inStaffScope(user, record)) return 'staff'
  return null
}

const canAssign = (user, record) => inStaffScope(user, record)
const canAddStaffUpdate = (user, record) => inStaffScope(user, record)

// SQL fragment limiting a list query to what the user may see. `alias` is the table alias.
function scopeClause(user, alias = 'r') {
  if (isCitizen(user)) return { sql: `${alias}.citizen_id = ?`, params: [user.id] }
  if (isSuperAdmin(user)) return { sql: '1 = 1', params: [] }
  if (isStaff(user)) return { sql: `${alias}.department_id = ?`, params: [user.department_id] }
  return { sql: '0 = 1', params: [] }
}

// User administration.
const canManageUsers = (user) => isSuperAdmin(user) || isDeptAdmin(user)
function canManageTargetUser(actor, target) {
  if (isSuperAdmin(actor)) return true
  // Department admins manage officers of their own department only; never themselves or admins.
  return isDeptAdmin(actor) && target.role === 'officer' && target.department_id === actor.department_id
}
function allowedRolesToCreate(actor) {
  if (isSuperAdmin(actor)) return ['officer', 'dept_admin', 'super_admin']
  if (isDeptAdmin(actor)) return ['officer']
  return []
}

module.exports = {
  STAFF_ROLES, isStaff, isCitizen, isSuperAdmin, isDeptAdmin,
  inStaffScope, isOwner, canViewRecord, actorKind, canAssign, canAddStaffUpdate,
  scopeClause, canManageUsers, canManageTargetUser, allowedRolesToCreate,
}
