const express = require('express')
const multer = require('multer')
const { requireAuth } = require('../middleware')
const { parse, z, id: idField } = require('../validators/common')
const v = require('../validators/records')

const idParam = (req) => parse(z.object({ id: idField('Id') }), req.params).id

// Routes shared by both domains. Each domain gets its OWN mount point, service and schemas.
function recordRoutes({ service, createSchema, limiters, config, withFeedback = false }) {
  const router = express.Router()
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: config.maxUploadsPerRecord } })

  router.use(requireAuth)
  router.post('/', limiters.submit, (req, res) => res.status(201).json(service.create(req.user, parse(createSchema, req.body))))
  router.get('/', (req, res) => res.json(service.list(req.user, parse(v.listSchema, req.query))))
  router.get('/:id', (req, res) => res.json(service.get(req.user, idParam(req))))
  router.patch('/:id', (req, res) => {
    const input = parse(z.object({ title: v.issueCreateSchema.shape.title.optional(), description: v.issueCreateSchema.shape.description.optional(),
      benefit: v.facilityCreateSchema.shape.benefit.optional(), priority: v.prioritySchema.shape.priority.optional() }), req.body)
    res.json(service.patch(req.user, idParam(req), input))
  })
  router.post('/:id/transitions', (req, res) => res.json(service.transition(req.user, idParam(req), parse(v.transitionSchema, req.body))))
  router.post('/:id/assign', (req, res) => res.json(service.assign(req.user, idParam(req), parse(v.assignSchema, req.body))))
  router.post('/:id/updates', (req, res) => res.status(201).json(service.addUpdate(req.user, idParam(req), parse(v.updateSchema, req.body))))
  router.post('/:id/attachments', limiters.upload, upload.array('files', config.maxUploadsPerRecord), (req, res) => {
    const body = parse(z.object({ isPublic: z.preprocess((x) => x === true || x === 'true', z.boolean()), purpose: z.enum(['evidence', 'completion']).default('evidence') }), req.body)
    const ids = service.addAttachments(req.user, idParam(req), req.files || [], body)
    res.status(201).json({ attachmentIds: ids })
  })
  if (withFeedback) router.post('/:id/feedback', (req, res) => res.json(service.submitFeedback(req.user, idParam(req), parse(v.feedbackSchema, req.body))))
  return router
}
module.exports = { recordRoutes, idParam }
