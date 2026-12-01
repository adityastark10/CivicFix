const fs = require('fs')
const path = require('path')
const { notFound } = require('../lib/errors')
const access = require('../policies/access')

// Serves an attachment only to people allowed to see it: the owner, in-scope staff, or anyone
// when the image was made public AND its record is publicly visible.
function createAttachmentService({ db, config, domains }) {
  function find(user, id) {
    const att = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id)
    if (!att) throw notFound('Attachment not found.')
    const domain = domains[att.entity_type]
    const record = domain.repo.findById(att.entity_id)
    if (!record) throw notFound('Attachment not found.')
    const publicOk = att.is_public && domain.workflow.publicStatuses.includes(record.status)
    const privateOk = !!user && access.canViewRecord(user, record) &&
      (access.isStaff(user) || att.uploader_id === user.id || att.is_public || att.purpose === 'completion')
    if (!publicOk && !privateOk) throw notFound('Attachment not found.')
    const file = path.join(config.uploadDir, path.basename(att.stored_name))
    if (!fs.existsSync(file)) throw notFound('Attachment not found.')
    return { file, mime: att.mime_type, name: att.original_name }
  }
  return { find }
}
module.exports = { createAttachmentService }
