const { z, text, optionalText, id, optionalId, location, pairCheck, pagination } = require('./common')

const base = {
  categoryId: id('Category'),
  title: text(5, 120, 'Title'),
  description: text(10, 2000, 'Description'),
  localityId: id('Locality'),
  locationText: text(3, 200, 'Location'),
  landmark: optionalText(120, 'Landmark'),
  ...location,
}

const issueCreateSchema = z.object(base).superRefine(pairCheck)
const facilityCreateSchema = z.object({
  ...base,
  benefit: text(10, 1000, 'Reason / benefit'),
}).superRefine(pairCheck)

const transitionSchema = z.object({
  to: z.string({ error: 'Target status is required.' }).min(1).max(40),
  reason: optionalText(1000, 'Reason'),
  visibility: z.enum(['public', 'internal']).optional(),
  duplicateOfId: optionalId('Duplicate record'),
  scheduledFor: z.preprocess((v) => (v === '' ? undefined : v),
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD.').optional()),
  assignedTo: optionalId('Assignee'),
})

const assignSchema = z.object({ assignedTo: id('Assignee') })
const updateSchema = z.object({
  body: text(1, 1000, 'Update'),
  visibility: z.enum(['public', 'internal']).default('internal'),
})
const feedbackSchema = z.object({
  rating: z.coerce.number().int().min(1, 'Rating must be 1 to 5.').max(5, 'Rating must be 1 to 5.'),
  comment: optionalText(500, 'Comment'),
})
const prioritySchema = z.object({ priority: z.enum(['low', 'normal', 'high', 'urgent']) })

const dateOnly = z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.').optional())
const listSchema = z.object({
  ...pagination,
  status: z.string().max(40).optional(),
  categoryId: optionalId('Category'),
  localityId: optionalId('Locality'),
  q: z.string().max(100).optional(),
  from: dateOnly,
  to: dateOnly,
  assignedTo: z.string().max(10).optional(), // 'me' | 'unassigned'
  overdue: z.enum(['true', 'false']).optional(),
  sort: z.enum(['newest', 'oldest', 'updated']).default('newest'),
})

module.exports = { issueCreateSchema, facilityCreateSchema, transitionSchema, assignSchema, updateSchema, feedbackSchema, prioritySchema, listSchema, dateOnly }
