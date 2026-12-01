const rateLimit = require('express-rate-limit')
const { HttpError, unauthorized, forbidden } = require('../lib/errors')
const { safeEqual } = require('../lib/ids')

// Loads the session (if any) from the HTTP-only cookie. Sets req.user / req.csrfToken, or null.
function sessionLoader({ auth, config }) {
  return (req, _res, next) => {
    const token = req.cookies?.[config.cookieName]
    const resolved = auth.resolve(token)
    req.sessionToken = token || null
    req.user = resolved ? resolved.user : null
    req.csrfToken = resolved ? resolved.csrfToken : null
    next()
  }
}

const requireAuth = (req, _res, next) => (req.user ? next() : next(unauthorized()))
const requireStaff = (req, _res, next) => {
  if (!req.user) return next(unauthorized())
  return ['officer', 'dept_admin', 'super_admin'].includes(req.user.role) ? next() : next(forbidden('This area is for municipal staff.'))
}

// CSRF defence for cookie-authenticated, state-changing requests:
//  1) if the browser sent an Origin header it must be one of our allowed origins;
//  2) for signed-in users the X-CSRF-Token header must match the session's token.
function csrfProtection({ config }) {
  const safe = new Set(['GET', 'HEAD', 'OPTIONS'])
  return (req, _res, next) => {
    if (safe.has(req.method)) return next()
    const origin = req.get('origin')
    if (origin && !config.isOriginAllowed(origin)) return next(forbidden('Request origin is not allowed.'))
    if (req.user) {
      const sent = req.get('x-csrf-token')
      if (!sent || !safeEqual(sent, req.csrfToken)) return next(forbidden('Security token missing or invalid. Please refresh the page.'))
    }
    return next()
  }
}

function limiter(config, { windowMs, limit, message }) {
  return rateLimit({
    windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false,
    skip: () => config.rateLimitDisabled,
    handler: (_req, res) => res.status(429).json({ message }),
  })
}
const makeLimiters = (config) => ({
  login: limiter(config, { windowMs: 15 * 60_000, limit: 10, message: 'Too many sign-in attempts. Please wait 15 minutes and try again.' }),
  register: limiter(config, { windowMs: 60 * 60_000, limit: 10, message: 'Too many sign-ups from this network. Please try again later.' }),
  submit: limiter(config, { windowMs: 60 * 60_000, limit: 30, message: 'You are submitting too quickly. Please try again in a while.' }),
  upload: limiter(config, { windowMs: 60 * 60_000, limit: 60, message: 'Too many uploads. Please try again later.' }),
  geocode: limiter(config, { windowMs: 60_000, limit: 20, message: 'Too many searches. Please wait a moment.' }),
  api: limiter(config, { windowMs: 60_000, limit: 600, message: 'Too many requests. Please slow down.' }),
})

function requestLogger(logger) {
  return (req, res, next) => {
    const start = process.hrtime.bigint()
    res.on('finish', () => {
      logger.info('http', {
        method: req.method, path: req.path, status: res.statusCode, ms: Math.round(Number(process.hrtime.bigint() - start) / 1e6),
        userId: req.user?.id ?? null,   // id only: never the cookie, token, body or query string
      })
    })
    next()
  }
}

function notFoundHandler(_req, res) { res.status(404).json({ message: 'Endpoint not found.' }) }

// Single place where errors become responses. Internal details go to the server log only.
function errorHandler(logger) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ message: err.message, ...(err.details || {}) })
    if (err?.name === 'MulterError') {
      const tooBig = err.code === 'LIMIT_FILE_SIZE'
      return res.status(tooBig ? 413 : 422).json({ message: tooBig ? 'That image is too large.' : 'Upload rejected.', fieldErrors: { files: tooBig ? 'Each image must be 5 MB or smaller.' : 'Too many files.' } })
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ message: 'Malformed JSON body.' })
    if (err?.type === 'entity.too.large') return res.status(413).json({ message: 'Request body too large.' })
    logger.error('unhandled_error', { method: req.method, path: req.path, message: err?.message, stack: err?.stack?.split('\n').slice(0, 4) })
    return res.status(500).json({ message: 'Something went wrong on our side. Please try again.' })
  }
}

module.exports = { sessionLoader, requireAuth, requireStaff, csrfProtection, makeLimiters, requestLogger, notFoundHandler, errorHandler }
