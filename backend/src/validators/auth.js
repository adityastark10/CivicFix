const { z, text, optionalId } = require('./common')

const phone = z.preprocess((v) => (typeof v === 'string' ? v.replace(/[\s-]/g, '') : v),
  z.string({ error: 'Phone number is required.' }).regex(/^\d{10}$/, 'Enter a valid 10-digit mobile number.'))

// bcrypt only uses the first 72 bytes, so cap there; require a letter and a digit.
const password = z.string({ error: 'Password is required.' })
  .min(8, 'Password must be at least 8 characters.')
  .max(72, 'Password must be at most 72 characters.')
  .regex(/[A-Za-z]/, 'Password must contain a letter.')
  .regex(/\d/, 'Password must contain a number.')

const registerSchema = z.object({
  fullName: text(2, 80, 'Full name'),
  phone,
  email: z.preprocess((v) => (v === '' ? undefined : v), z.string().email('Enter a valid email address.').max(120).optional()),
  password,
  localityId: optionalId('Locality'),
})

const loginSchema = z.object({
  phone,
  password: z.string({ error: 'Password is required.' }).min(1, 'Password is required.').max(200),
})

module.exports = { registerSchema, loginSchema, phone, password }
