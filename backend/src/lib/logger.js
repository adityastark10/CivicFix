// Minimal structured logger with redaction. Never log passwords, tokens, cookies or full phone numbers.
const SENSITIVE_KEYS = /pass(word)?|token|secret|cookie|authorization|csrf|session|phone|email/i

function redact(value, depth = 0) {
  if (value == null || depth > 4) return value
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1))
  if (typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEYS.test(k) ? '[redacted]' : redact(v, depth + 1)
    }
    return out
  }
  return value
}

function createLogger({ silent = false } = {}) {
  const write = (level, msg, meta) => {
    if (silent) return
    const line = { t: new Date().toISOString(), level, msg, ...(meta ? { meta: redact(meta) } : {}) }
    const out = level === 'error' ? console.error : console.log
    out(JSON.stringify(line))
  }
  return {
    info: (m, meta) => write('info', m, meta),
    warn: (m, meta) => write('warn', m, meta),
    error: (m, meta) => write('error', m, meta),
  }
}

module.exports = { createLogger, redact }
