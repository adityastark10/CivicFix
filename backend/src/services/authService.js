const bcrypt = require('bcryptjs')
const { sha256, randomToken } = require('../lib/ids')
const { nowIso } = require('../lib/time')
const { invalid, unauthorized, forbidden } = require('../lib/errors')

// Compared against when the phone is unknown so response time doesn't reveal which phones exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 4)

function createAuthService({ repos, config }) {
  const publicUser = (u) => u && ({
    id: u.id, fullName: u.full_name, phone: u.phone, email: u.email, role: u.role,
    departmentId: u.department_id, localityId: u.locality_id,
    departmentName: u.department_id ? repos.meta.departmentById(u.department_id)?.name : null,
  })

  function startSession(userId) {
    const token = randomToken(32)
    const csrfToken = randomToken(24)
    const createdAt = nowIso()
    const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3_600_000).toISOString()
    repos.sessions.insert({ id: sha256(token), userId, csrfToken, createdAt, expiresAt })
    repos.sessions.purgeExpired()
    return { token, csrfToken, expiresAt }
  }

  async function register(input) {
    const fieldErrors = {}
    if (repos.users.findByPhone(input.phone)) fieldErrors.phone = 'An account with this phone number already exists.'
    if (input.email && repos.users.findByEmail(input.email)) fieldErrors.email = 'An account with this email already exists.'
    if (input.localityId && !repos.meta.localityById(input.localityId)) fieldErrors.localityId = 'Choose a valid locality.'
    if (Object.keys(fieldErrors).length) throw invalid('Could not create the account.', fieldErrors)
    const passwordHash = await bcrypt.hash(input.password, config.bcryptRounds)
    const id = repos.users.insert({
      fullName: input.fullName, phone: input.phone, email: input.email ?? null, passwordHash,
      role: 'citizen', localityId: input.localityId ?? null,
    })
    repos.audit.log({ actorId: id, action: 'user.registered', entityType: 'user', entityId: id })
    return { user: publicUser(repos.users.findById(id)), session: startSession(id) }
  }

  async function login({ phone, password }) {
    const user = repos.users.findByPhone(phone)
    const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH)
    if (!user || !ok) throw unauthorized('Invalid phone number or password.')
    if (!user.active) throw forbidden('This account has been disabled. Contact your administrator.')
    return { user: publicUser(user), session: startSession(user.id) }
  }

  const logout = (token) => token && repos.sessions.delete(sha256(token))

  // Resolves a cookie token to { user, csrfToken } or null. Expired / disabled => null.
  function resolve(token) {
    if (!token) return null
    const row = repos.sessions.find(sha256(token))
    if (!row) return null
    if (row.expires_at < nowIso() || !row.active) { repos.sessions.delete(row.session_id); return null }
    return { user: row, csrfToken: row.csrf_token }
  }

  return { register, login, logout, resolve, publicUser }
}
module.exports = { createAuthService }
