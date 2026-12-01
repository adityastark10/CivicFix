const express = require('express')
const { requireAuth, requireStaff } = require('../middleware')
const { parse, z, id: idField, optionalId } = require('../validators/common')
const { registerSchema, loginSchema } = require('../validators/auth')
const { issueCreateSchema, facilityCreateSchema, dateOnly } = require('../validators/records')
const admin = require('../validators/admin')
const { recordRoutes } = require('./records')
const { issueWorkflow, facilityWorkflow } = require('../services/workflows')
const access = require('../policies/access')
const { unauthorized } = require('../lib/errors')

function buildRouter(ctx) {
  const { services, repos, config, limiters } = ctx
  const router = express.Router()
  router.use(limiters.api)

  const setSessionCookie = (res, session) => res.cookie(config.cookieName, session.token, {
    httpOnly: true, sameSite: 'lax', secure: config.isProduction, path: '/', maxAge: config.sessionTtlHours * 3_600_000,
  })
  const sessionPayload = (user, csrfToken) => ({ user, csrfToken })

  router.get('/health', (_req, res) => res.json({ status: 'ok' }))

  // ---- Auth -------------------------------------------------------------------------------
  router.post('/auth/register', limiters.register, async (req, res) => {
    const { user, session } = await services.auth.register(parse(registerSchema, req.body))
    setSessionCookie(res, session)
    res.status(201).json(sessionPayload(user, session.csrfToken))
  })
  router.post('/auth/login', limiters.login, async (req, res) => {
    const { user, session } = await services.auth.login(parse(loginSchema, req.body))
    setSessionCookie(res, session)
    res.json(sessionPayload(user, session.csrfToken))
  })
  router.post('/auth/logout', (req, res) => {
    services.auth.logout(req.sessionToken)
    res.clearCookie(config.cookieName, { path: '/' })
    res.json({ ok: true })
  })
  router.get('/auth/me', (req, res) => {
    if (!req.user) throw unauthorized()
    res.json(sessionPayload(services.auth.publicUser(req.user), req.csrfToken))
  })

  // ---- Configuration data the UI renders from (never hard-coded in the frontend) -------------
  router.get('/meta', (_req, res) => {
    const tree = (kind) => {
      const all = repos.meta.categories(kind)
      return all.filter((c) => !c.parent_id).map((c) => ({
        id: c.id, code: c.code, name: c.name, icon: c.icon, departmentId: c.department_id,
        children: all.filter((k) => k.parent_id === c.id).map((k) => ({ id: k.id, code: k.code, name: k.name })),
      }))
    }
    res.json({
      departments: repos.meta.departments(),
      localities: repos.meta.localities().map((l) => ({ id: l.id, city: l.city, name: l.name, latitude: l.latitude, longitude: l.longitude })),
      issueCategories: tree('issue'),
      facilityCategories: tree('facility'),
      workflows: {
        issue: { statuses: issueWorkflow.statuses, publicStatuses: issueWorkflow.publicStatuses },
        facility: { statuses: facilityWorkflow.statuses, publicStatuses: facilityWorkflow.publicStatuses },
      },
    })
  })

  // ---- The two domains: separate mounts, services, schemas -----------------------------------
  router.use('/issues', recordRoutes({ service: services.issues, createSchema: issueCreateSchema, limiters, config, withFeedback: true }))
  router.use('/facility-requests', recordRoutes({ service: services.facilities, createSchema: facilityCreateSchema, limiters, config }))

  // ---- Attachments (private unless the image was made public on a public record) ------------
  router.get('/attachments/:id', (req, res) => {
    const { id } = parse(z.object({ id: idField('Id') }), req.params)
    const { file, mime, name } = services.attachments.find(req.user, id)
    res.set('Content-Type', mime)
    res.set('Content-Disposition', `inline; filename="${name.replace(/[^\w.\- ]/g, '_')}"`)
    res.set('Cache-Control', 'private, max-age=300')
    res.sendFile(file)
  })

  // ---- Dashboards -----------------------------------------------------------------------
  router.get('/dashboard', requireAuth, (req, res) => {
    const user = req.user
    if (access.isCitizen(user)) {
      return res.json({
        role: 'citizen',
        issues: services.issues.citizenSummary(user.id),
        facilities: services.facilities.citizenSummary(user.id),
        recentNotifications: repos.notifications.forUser(user.id, 5),
      })
    }
    const total = (svc, q) => svc.list(user, { page: 1, pageSize: 1, sort: 'newest', ...q }).total
    res.json({
      role: user.role,
      queue: {
        issuesAwaitingReview: total(services.issues, { status: 'submitted,under_review' }),
        facilitiesAwaitingDecision: total(services.facilities, { status: 'submitted,under_review' }),
        assignedToMe: total(services.issues, { assignedTo: 'me', status: issueWorkflow.activeStatuses.join(',') })
          + total(services.facilities, { assignedTo: 'me', status: facilityWorkflow.activeStatuses.join(',') }),
        issuesOverdue: total(services.issues, { overdue: 'true' }),
        issuesInProgress: total(services.issues, { status: 'in_progress' }),
      },
    })
  })

  // ---- Map ------------------------------------------------------------------------------
  const mapQuery = z.object({
    type: z.enum(['all', 'issue', 'facility']).default('all'),
    view: z.enum(['public', 'private']).optional(),
    categoryId: optionalId('Category'), localityId: optionalId('Locality'), departmentId: optionalId('Department'),
    status: z.string().max(80).optional(), from: dateOnly, to: dateOnly, q: z.string().max(100).optional(),
  })
  router.get('/map/markers', (req, res) => {
    const q = parse(mapQuery, req.query)
    const view = q.view || (access.isStaff(req.user) ? 'private' : 'public')
    if (view === 'private' && !req.user) throw unauthorized()
    const { type, view: _v, ...filters } = q
    res.json({
      view,
      issues: type === 'facility' ? [] : services.issues.mapMarkers(req.user, filters, { view }),
      facilities: type === 'issue' ? [] : services.facilities.mapMarkers(req.user, filters, { view }),
    })
  })
  router.get('/map/summary', (_req, res) => res.json(services.analytics.publicMapSummary()))
  router.get('/geo/search', limiters.geocode, async (req, res) => {
    const { q } = parse(z.object({ q: z.string().trim().min(3, 'Type at least 3 characters.').max(120) }), req.query)
    res.json({ results: await services.geocode.search(q) })
  })

  // ---- Analytics (staff, role-scoped) ---------------------------------------------------
  router.get('/analytics/overview', requireStaff, (req, res) => {
    const f = parse(z.object({ from: dateOnly, to: dateOnly, localityId: optionalId('Locality'), departmentId: optionalId('Department') }), req.query)
    res.json(services.analytics.overview(req.user, f))
  })

  // ---- Notifications ----------------------------------------------------------------------
  router.get('/notifications', requireAuth, (req, res) => res.json({
    unread: repos.notifications.unreadCount(req.user.id), items: repos.notifications.forUser(req.user.id, 50),
  }))
  router.post('/notifications/read-all', requireAuth, (req, res) => { repos.notifications.markAllRead(req.user.id); res.json({ ok: true }) })
  router.post('/notifications/:id/read', requireAuth, (req, res) => {
    const { id } = parse(z.object({ id: idField('Id') }), req.params)
    repos.notifications.markRead(req.user.id, id); res.json({ ok: true })
  })

  // ---- Administration -------------------------------------------------------------------
  const a = express.Router(); a.use(requireStaff)
  const idP = (req) => parse(z.object({ id: idField('Id') }), req.params).id
  a.get('/users', (req, res) => res.json({ users: services.admin.listUsers(req.user) }))
  a.post('/users', async (req, res) => res.status(201).json(await services.admin.createStaff(req.user, parse(admin.createStaffSchema, req.body))))
  a.patch('/users/:id', (req, res) => res.json(services.admin.updateUser(req.user, idP(req), parse(admin.updateUserSchema, req.body))))
  a.get('/categories', (req, res) => { if (!access.isSuperAdmin(req.user)) throw require('../lib/errors').forbidden(); res.json({ categories: repos.meta.categories(null, { includeInactive: true }) }) })
  a.post('/categories', (req, res) => res.status(201).json(services.admin.createCategory(req.user, parse(admin.categorySchema, req.body))))
  a.patch('/categories/:id', (req, res) => res.json(services.admin.updateCategory(req.user, idP(req), parse(admin.categoryPatchSchema, req.body))))
  a.get('/audit-logs', (req, res) => res.json({ logs: services.admin.auditLogs(req.user, parse(z.object({ limit: z.coerce.number().int().min(1).max(200).default(100), offset: z.coerce.number().int().min(0).default(0) }), req.query)) }))
  a.get('/jobs', (req, res) => res.json({ jobs: services.admin.listJobs(req.user, req.query.status || null) }))
  a.post('/jobs/:id/retry', (req, res) => res.json(services.admin.retryJob(req.user, idP(req))))
  router.use('/admin', a)

  return router
}
module.exports = { buildRouter }
