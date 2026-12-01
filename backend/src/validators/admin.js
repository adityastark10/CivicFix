const { z, text, optionalId, id } = require('./common')
const { phone, password } = require('./auth')

const createStaffSchema = z.object({
  fullName: text(2, 80, 'Full name'),
  phone,
  email: z.preprocess((v) => (v === '' ? undefined : v), z.string().email('Enter a valid email address.').max(120).optional()),
  password,
  role: z.enum(['officer', 'dept_admin', 'super_admin']),
  departmentId: optionalId('Department'),
})
const updateUserSchema = z.object({
  role: z.enum(['officer', 'dept_admin', 'super_admin']).optional(),
  departmentId: optionalId('Department'),
  active: z.boolean().optional(),
})
const categorySchema = z.object({
  kind: z.enum(['issue', 'facility']),
  parentId: optionalId('Parent category'),
  code: z.string().regex(/^[a-z0-9_]{3,40}$/, 'Use 3-40 lowercase letters, digits or underscores.'),
  name: text(3, 80, 'Name'),
  icon: z.string().max(20).default('pin'),
  departmentId: id('Department'),
  slaDays: z.coerce.number().int().min(1).max(365).default(7),
})
const categoryPatchSchema = z.object({
  name: text(3, 80, 'Name').optional(),
  departmentId: optionalId('Department'),
  slaDays: z.coerce.number().int().min(1).max(365).optional(),
  active: z.boolean().optional(),
})

module.exports = { createStaffSchema, updateUserSchema, categorySchema, categoryPatchSchema }
