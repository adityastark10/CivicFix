const { z } = require('zod')
const { invalid } = require('../lib/errors')

// Validates untrusted input and throws a 422 with per-field messages the UI can render.
function parse(schema, data) {
  const result = schema.safeParse(data ?? {})
  if (result.success) return result.data
  const fieldErrors = {}
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_'
    if (!fieldErrors[key]) fieldErrors[key] = issue.message
  }
  throw invalid('Please correct the highlighted fields.', fieldErrors)
}

// Strips control characters and collapses whitespace-only strings. Output is still escaped by
// the UI (React) and the API returns JSON, so this is hygiene, not the XSS defence.
const cleanText = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim() : v)

const text = (min, max, label) =>
  z.preprocess(cleanText, z.string({ error: `${label} is required.` })
    .min(min, `${label} must be at least ${min} characters.`)
    .max(max, `${label} must be at most ${max} characters.`))

const optionalText = (max, label) =>
  z.preprocess((v) => { const c = cleanText(v); return c === '' ? undefined : c }, z.string().max(max, `${label} must be at most ${max} characters.`).optional())

const id = (label) => z.coerce.number({ error: `${label} is required.` }).int(`${label} is invalid.`).positive(`${label} is invalid.`)
const optionalId = (label) => z.preprocess((v) => (v === '' || v === null ? undefined : v), id(label).optional())

const optionalNumber = z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().optional())

// Coordinates are optional but must come as a valid pair.
const location = {
  latitude: optionalNumber.refine((v) => v === undefined || (v >= -90 && v <= 90), 'Latitude must be between -90 and 90.'),
  longitude: optionalNumber.refine((v) => v === undefined || (v >= -180 && v <= 180), 'Longitude must be between -180 and 180.'),
  locationSource: z.enum(['gps', 'map', 'geocode', 'manual']).default('manual'),
}
const pairCheck = (v, ctx) => {
  if ((v.latitude === undefined) !== (v.longitude === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['latitude'], message: 'Provide both latitude and longitude, or neither.' })
  }
}

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}

module.exports = { z, parse, text, optionalText, id, optionalId, optionalNumber, location, pairCheck, pagination, cleanText }
