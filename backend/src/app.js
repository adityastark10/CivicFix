// Application factory: wires config -> db -> repositories -> services -> routes.
// Building it from injected dependencies keeps tests simple (in-memory DB, fake geocoder, etc.).
const fs = require('fs')
const path = require('path')
const express = require('express')
const helmet = require('helmet')
const cors = require('cors')
const cookieParser = require('cookie-parser')
const { createLogger } = require('./lib/logger')
const { createCache } = require('./lib/cache')
const { createCoreRepos } = require('./repositories/core')
const { createRecordRepo, issueDomain, facilityDomain } = require('./repositories/records')
const { createRecordService } = require('./services/recordService')
const { issueWorkflow, facilityWorkflow } = require('./services/workflows')
const { createAuthService } = require('./services/authService')
const { createNotifier } = require('./services/notifications')
const { createAnalyticsService } = require('./services/analyticsService')
const { createAdminService } = require('./services/adminService')
const { createAttachmentService } = require('./services/attachmentService')
const { createGeocodeService } = require('./services/geocodeService')
const mw = require('./middleware')
const { buildRouter } = require('./routes')

function createApp({ config, db, logger = createLogger({ silent: config.nodeEnv === 'test' }), overrides = {} }) {
  const repos = createCoreRepos(db)
  const cache = createCache({ ttlMs: 60_000 })
  const notifier = createNotifier({ repos, config, logger, channel: overrides.notifyChannel })

  const issueRepo = createRecordRepo(db, issueDomain)
  const facilityRepo = createRecordRepo(db, facilityDomain)
  const services = {
    auth: createAuthService({ repos, config }),
    issues: createRecordService({ db, repo: issueRepo, workflow: issueWorkflow, repos, notifier, cache, config }),
    facilities: createRecordService({ db, repo: facilityRepo, workflow: facilityWorkflow, repos, notifier, cache, config }),
    analytics: createAnalyticsService({ db, cache }),
    admin: createAdminService({ repos, config, cache }),
    geocode: createGeocodeService({ config, cache, fetchImpl: overrides.fetch, sleep: overrides.sleep }),
    attachments: createAttachmentService({
      db, config, domains: { issue: { repo: issueRepo, workflow: issueWorkflow }, facility: { repo: facilityRepo, workflow: facilityWorkflow } },
    }),
  }
  const limiters = mw.makeLimiters(config)
  const ctx = { config, db, repos, services, limiters, notifier, cache, logger }

  const app = express()
  app.disable('x-powered-by')
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'img-src': ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org', 'https://*.tile.openstreetmap.org'],
    } },
  }))
  app.use(cors({ origin: (origin, cb) => cb(null, !origin || config.isOriginAllowed(origin)), credentials: true }))
  app.use(express.json({ limit: '100kb' }))
  app.use(cookieParser())
  app.use(mw.requestLogger(logger))
  app.use('/api', mw.sessionLoader({ auth: services.auth, config }))
  app.use('/api', mw.csrfProtection({ config }))
  app.use('/api', buildRouter(ctx))
  // Optional: serve the built React app from the same origin (production / single-port demo).
  const dist = overrides.frontendDist ?? config.frontendDist
  if (dist && fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: config.isProduction ? '1h' : 0 }))
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')))
  }
  app.use(mw.notFoundHandler)
  app.use(mw.errorHandler(logger))
  return { app, ctx }
}
module.exports = { createApp }
