// Central, validated configuration. Everything environment-specific is read here once so the
// rest of the code never touches process.env directly.
const path = require('path')

function loadDotEnv() {
  // Tiny .env loader (avoids another dependency). Real environment variables win.
  const file = path.join(__dirname, '..', '..', '.env')
  let text
  try { text = require('fs').readFileSync(file, 'utf8') } catch { return }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase())
}

function int(value, fallback) {
  const n = Number.parseInt(value, 10)
  return Number.isFinite(n) ? n : fallback
}

function buildConfig(env = process.env) {
  const root = path.join(__dirname, '..', '..')
  const nodeEnv = env.NODE_ENV || 'development'
  const config = {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port: int(env.PORT, 3001),
    corsOrigins: (env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
      .split(',').map((s) => s.trim()).filter(Boolean),
    databasePath: path.resolve(root, env.DATABASE_PATH || './data/civicfix.sqlite'),
    uploadDir: path.resolve(root, env.UPLOAD_DIR || './uploads'),
    maxUploadBytes: int(env.MAX_UPLOAD_BYTES, 5 * 1024 * 1024),
    maxUploadsPerRecord: 5,
    sessionTtlHours: int(env.SESSION_TTL_HOURS, 168),
    cookieName: 'cf_sid',
    bcryptRounds: nodeEnv === 'test' ? 4 : 12,
    rateLimitDisabled: bool(env.RATE_LIMIT_DISABLED, false),
    geocoder: {
      enabled: bool(env.GEOCODER_ENABLED, true),
      url: env.GEOCODER_URL || 'https://nominatim.openstreetmap.org/search',
      userAgent: env.GEOCODER_USER_AGENT || 'CivicFix-prototype/1.0 (contact not configured)',
      timeoutMs: int(env.GEOCODER_TIMEOUT_MS, 4000),
      cacheTtlMs: 24 * 60 * 60 * 1000,
    },
    frontendDist: env.FRONTEND_DIST ? path.resolve(root, env.FRONTEND_DIST) : path.resolve(root, '..', 'frontend', 'dist'),
    notifyChannel: env.NOTIFY_CHANNEL || 'log',
    notificationMaxAttempts: 5,
  }
  // In development any localhost / 127.0.0.1 port is fine (Vite may pick 5174 when 5173 is busy).
  // In production only the explicit CORS_ORIGINS list is accepted.
  config.isOriginAllowed = (origin) => {
    if (config.corsOrigins.includes(origin)) return true
    if (config.isProduction) return false
    try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname) } catch { return false }
  }
  return config
}

loadDotEnv()
module.exports = { buildConfig, config: buildConfig() }
