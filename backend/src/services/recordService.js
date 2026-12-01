// Business logic for ONE domain (issues or facility requests). Built from a domain descriptor so
// the two workflows stay separate (own table, own history, own transition rules) while the
// security-critical plumbing (scoping, transitions, audit, notifications) is written only once.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { baseDto, publicMarkerDto } = require('./dto')
const { REASON_MIN, describeAllowed } = require('./workflows')
const access = require('../policies/access')
const { nowIso, addDays } = require('../lib/time')
const { notFound, forbidden, conflict, invalid, badRequest } = require('../lib/errors')
const { detectImageType } = require('../lib/fileType')

function createRecordService({ db, repo, workflow, repos, notifier, cache, config }) {
  const kind = workflow.kind
  const label = kind === 'issue' ? 'issue report' : 'facility request'
  const isIssue = kind === 'issue'

  const audit = (user, action, id, detail) =>
    repos.audit.log({ actorId: user.id, action, entityType: kind, entityId: id, detail })

  function loadVisible(user, id) {
    const row = repo.findById(id)
    // 404 (not 403) when the record is out of scope so ids cannot be probed.
    if (!row || !access.canViewRecord(user, row)) throw notFound(`${label[0].toUpperCase()}${label.slice(1)} not found.`)
    return row
  }

  function validateAssignee(assigneeId, row) {
    const assignee = repos.users.findById(assigneeId)
    if (!assignee || !assignee.active || !['officer', 'dept_admin'].includes(assignee.role) || assignee.department_id !== row.department_id) {
      throw invalid('Assignee must be an active officer of the responsible department.', { assignedTo: 'Choose an officer from this department.' })
    }
    return assignee
  }

  function doAssign(user, row, assigneeId) {
    validateAssignee(assigneeId, row)
    repo.update(row.id, { assigned_to: assigneeId })
    const assignmentId = repo.addAssignment({ recordId: row.id, assignedTo: assigneeId, assignedBy: user.id })
    audit(user, `${kind}.assigned`, row.id, { assignedTo: assigneeId })
    if (assigneeId !== user.id) {
      notifier.queue({
        dedupeKey: `assign:${kind}:${row.id}:${assignmentId}`, userId: assigneeId, kind: 'assigned',
        title: `Assigned to you: ${row.reference}`, body: row.title, entityType: kind, entityId: row.id,
      })
    }
  }

  function create(user, input) {
    if (!access.isCitizen(user)) throw forbidden('Only citizens can submit reports and requests.')
    const category = repos.meta.categoryById(input.categoryId)
    if (!category || category.kind !== kind || !category.active) throw invalid('Choose a valid category.', { categoryId: 'Choose a valid category.' })
    if (category.child_count > 0) throw invalid('Choose a specific sub-category.', { categoryId: 'Choose a specific sub-category.' })
    if (!repos.meta.localityById(input.localityId)) throw invalid('Choose a valid locality.', { localityId: 'Choose a valid locality.' })

    const id = db.transaction(() => {
      const now = nowIso()
      const fields = {
        citizen_id: user.id, category_id: category.id, department_id: category.department_id,
        title: input.title, description: input.description, status: workflow.initial,
        locality_id: input.localityId, location_text: input.locationText, landmark: input.landmark ?? null,
        latitude: input.latitude ?? null, longitude: input.longitude ?? null, location_source: input.locationSource,
        is_demo: input.isDemo ? 1 : 0,
      }
      if (isIssue) { fields.priority = 'normal'; fields.due_at = addDays(now, category.sla_days) } else { fields.benefit = input.benefit }
      const newId = repo.insert(fields)
      repo.addHistory({ recordId: newId, from: null, to: workflow.initial, actorId: user.id, reason: null, visibility: 'public' })
      audit(user, `${kind}.created`, newId, { categoryId: category.id })
      cache.invalidateAll()
      return newId
    })()
    return get(user, id)
  }

  function filtersFromQuery(user, q, extra = {}) {
    const f = { ...q, ...extra }
    if (q.assignedTo === 'me') f.assignedToUserId = user.id
    if (q.assignedTo === 'unassigned') f.unassigned = true
    if (q.overdue === 'true' && isIssue) f.overdueStatuses = workflow.activeStatuses
    return f
  }

  function list(user, query) {
    const scope = access.scopeClause(user, 'r')
    const { rows, total } = repo.list(scope, filtersFromQuery(user, query), { page: query.page, pageSize: query.pageSize, sort: query.sort })
    return { data: rows.map((r) => baseDto(r, workflow, user)), page: query.page, pageSize: query.pageSize, total }
  }

  function get(user, id) {
    const row = loadVisible(user, id)
    const staff = access.isStaff(user)
    const dto = baseDto(row, workflow, user)
    dto.history = repo.history(id, { includeInternal: staff }).map((h) => ({
      id: h.id, from: h.from_status, to: h.to_status, toLabel: workflow.statuses[h.to_status], reason: h.reason,
      visibility: h.visibility, at: h.created_at, actorName: h.actor_name, actorRole: h.actor_role,
    }))
    dto.updates = repo.updates(id, { includeInternal: staff }).map((u) => ({
      id: u.id, body: u.body, visibility: u.visibility, at: u.created_at, authorName: u.author_name, authorRole: u.author_role,
    }))
    dto.attachments = repo.attachments(id)
      .filter((a) => staff || a.uploader_id === user.id || a.is_public || a.purpose === 'completion')
      .map((a) => ({ id: a.id, name: a.original_name, mimeType: a.mime_type, size: a.size_bytes, purpose: a.purpose, isPublic: !!a.is_public, at: a.created_at }))
    const kindOfActor = access.actorKind(user, row)
    dto.allowedTransitions = kindOfActor ? describeAllowed(workflow, row.status, kindOfActor) : []
    dto.canAssign = access.canAssign(user, row)
    if (staff) {
      dto.citizen = { name: row.citizen_name, phone: row.citizen_phone }
      dto.assignments = repo.assignments(id).map((a) => ({ at: a.created_at, assignedTo: a.assigned_to_name, assignedBy: a.assigned_by_name }))
      dto.assignableStaff = repos.users.assignableStaff(row.department_id).map((s) => ({ id: s.id, name: s.full_name, role: s.role }))
    }
    if (isIssue && access.isOwner(user, row) && row.status === 'resolved' && !row.feedback_rating) dto.awaitingFeedback = true
    return dto
  }

  // Core transition. Runs inside a transaction supplied by the caller.
  function applyTransition(user, row, input, { feedback } = {}) {
    const kindOfActor = access.actorKind(user, row)
    const spec = workflow.transitions[row.status]?.[input.to]
    if (!workflow.statuses[input.to] || !spec) {
      throw conflict(`This ${label} cannot move from "${workflow.statuses[row.status]}" to "${workflow.statuses[input.to] || input.to}".`)
    }
    if (!kindOfActor || !spec.actors.includes(kindOfActor)) throw forbidden('You are not allowed to make this status change.')

    const reason = input.reason?.trim() || null
    if (spec.reason === 'required' && (!reason || reason.length < REASON_MIN)) {
      throw invalid('A reason is required for this change.', { reason: `Explain the reason (at least ${REASON_MIN} characters).` })
    }
    const now = nowIso()
    const patch = { status: input.to }
    if (spec.needsDuplicateOf) {
      const other = input.duplicateOfId && repo.findById(input.duplicateOfId)
      if (!other || other.id === row.id) throw invalid('Choose the original report this duplicates.', { duplicateOfId: 'Enter the reference id of the original report.' })
      patch.duplicate_of = other.id
    }
    if (spec.needsScheduledFor) {
      const d = input.scheduledFor
      const valid = d && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && d >= now.slice(0, 10)
      if (!valid) throw invalid('Choose a scheduled date (today or later).', { scheduledFor: 'Choose a date that is today or later.' })
      patch.scheduled_for = d
    }

    if (isIssue) {
      if (input.to === 'under_review' && !row.first_reviewed_at) patch.first_reviewed_at = now
      if (input.to === 'resolved') patch.resolved_at = now
      if (input.to === 'closed') patch.closed_at = now
      if (input.to === 'reopened') {
        patch.resolved_at = null; patch.closed_at = null
        patch.due_at = addDays(now, repos.meta.categoryById(row.category_id).sla_days)
      }
    } else {
      if (input.to === 'under_review' && !row.first_reviewed_at) patch.first_reviewed_at = now
      if (['approved', 'rejected', 'deferred'].includes(input.to)) { patch.decided_at = now; patch.decision_reason = reason }
      if (input.to === 'implemented') patch.implemented_at = now
      if (input.to === 'closed') patch.closed_at = now
    }
    if (feedback) { patch.feedback_rating = feedback.rating; patch.feedback_comment = feedback.comment ?? null }

    // Rejections/deferrals/etc. must explain themselves to the citizen; otherwise the actor may
    // mark the note internal. Citizen-authored notes are always visible to the citizen.
    const visibility = spec.publicReason || kindOfActor === 'citizen' ? 'public' : (input.visibility || 'public')

    repo.update(row.id, patch)
    const historyId = repo.addHistory({ recordId: row.id, from: row.status, to: input.to, actorId: user.id, reason, visibility })
    audit(user, `${kind}.status_changed`, row.id, { from: row.status, to: input.to, visibility })

    if (kindOfActor === 'staff' && input.assignedTo) doAssign(user, { ...row, ...patch }, input.assignedTo)

    const refreshed = { ...row, ...patch }
    if (kindOfActor === 'staff') {
      notifier.queue({
        dedupeKey: `status:${kind}:${row.id}:${historyId}`, userId: row.citizen_id, kind: 'status_changed',
        title: `${row.reference}: ${workflow.statuses[input.to]}`,
        body: visibility === 'public' && reason ? reason : `Status changed to ${workflow.statuses[input.to]}.`,
        entityType: kind, entityId: row.id,
      })
    } else if (refreshed.assigned_to) {
      notifier.queue({
        dedupeKey: `citizen-action:${kind}:${row.id}:${historyId}`, userId: refreshed.assigned_to, kind: 'citizen_response',
        title: `${row.reference}: citizen action (${workflow.statuses[input.to]})`, body: reason || row.title, entityType: kind, entityId: row.id,
      })
    }
    cache.invalidateAll()
    return historyId
  }

  function transition(user, id, input) {
    db.transaction(() => applyTransition(user, loadVisible(user, id), input))()
    return get(user, id)
  }

  function assign(user, id, { assignedTo }) {
    db.transaction(() => {
      const row = loadVisible(user, id)
      if (!access.canAssign(user, row)) throw forbidden('You cannot assign this record.')
      if (!workflow.activeStatuses.includes(row.status)) throw conflict('Closed records cannot be assigned.')
      doAssign(user, row, assignedTo)
      cache.invalidateAll()
    })()
    return get(user, id)
  }

  function addUpdate(user, id, { body, visibility }) {
    db.transaction(() => {
      const row = loadVisible(user, id)
      if (!access.canAddStaffUpdate(user, row)) throw forbidden('Only staff can post updates.')
      const updateId = repo.addUpdate({ recordId: id, authorId: user.id, visibility, body })
      audit(user, `${kind}.update_added`, id, { visibility })
      if (visibility === 'public') {
        notifier.queue({
          dedupeKey: `update:${kind}:${id}:${updateId}`, userId: row.citizen_id, kind: 'update',
          title: `${row.reference}: new update`, body, entityType: kind, entityId: id,
        })
      }
      cache.invalidateAll()
    })()
    return get(user, id)
  }

  // Authorized, limited edits. Citizens may fix wording while the record is still with them;
  // staff may set priority (issues). Status/assignee are never patchable here.
  function patch(user, id, input) {
    db.transaction(() => {
      const row = loadVisible(user, id)
      const changes = {}
      if (access.isOwner(user, row)) {
        if (!['submitted', 'needs_information'].includes(row.status)) throw conflict('This record can no longer be edited by you.')
        for (const k of ['title', 'description', ...(isIssue ? [] : ['benefit'])]) if (input[k] !== undefined) changes[k] = input[k]
      } else if (access.inStaffScope(user, row)) {
        if (isIssue && input.priority) changes.priority = input.priority
      } else throw forbidden()
      if (!Object.keys(changes).length) throw badRequest('No editable fields were provided.')
      repo.update(id, changes)
      audit(user, `${kind}.edited`, id, { fields: Object.keys(changes) })
      cache.invalidateAll()
    })()
    return get(user, id)
  }

  function submitFeedback(user, id, { rating, comment }) {
    if (!isIssue) throw notFound()
    db.transaction(() => {
      const row = loadVisible(user, id)
      if (!access.isOwner(user, row)) throw forbidden('Only the reporter can leave feedback.')
      if (row.status !== 'resolved') throw conflict('Feedback can be given once the issue is resolved.')
      if (row.feedback_rating) throw conflict('Feedback was already submitted.')
      applyTransition(user, row, { to: 'closed', reason: comment ? `Citizen confirmed resolution: ${comment}` : `Citizen confirmed resolution (rating ${rating}/5).` },
        { feedback: { rating, comment } })
    })()
    return get(user, id)
  }

  // ---- Attachments --------------------------------------------------------------------------
  function addAttachments(user, id, files, { isPublic = false, purpose = 'evidence' } = {}) {
    const row = loadVisible(user, id)
    const owner = access.isOwner(user, row)
    if (owner && ['rejected', 'duplicate', 'closed'].includes(row.status)) throw conflict('This record is closed for new attachments.')
    if (!owner && !access.inStaffScope(user, row)) throw forbidden()
    if (owner && purpose !== 'evidence') throw forbidden('Only staff can add completion evidence.')
    if (!files.length) throw badRequest('Attach at least one image.')
    if (repo.countAttachments(id) + files.length > config.maxUploadsPerRecord) {
      throw invalid(`A record can have at most ${config.maxUploadsPerRecord} attachments.`, { files: `At most ${config.maxUploadsPerRecord} images per record.` })
    }
    // Verify every file BEFORE writing anything.
    const checked = files.map((f) => {
      const type = detectImageType(f.buffer)
      if (!type) throw invalid('Only JPEG, PNG or WebP images are accepted.', { files: `"${f.originalname}" is not a valid JPEG, PNG or WebP image.` })
      return { file: f, type }
    })
    fs.mkdirSync(config.uploadDir, { recursive: true })
    const written = []
    try {
      const out = db.transaction(() => checked.map(({ file, type }) => {
        const storedName = `${crypto.randomUUID()}.${type.ext}`
        fs.writeFileSync(path.join(config.uploadDir, storedName), file.buffer, { flag: 'wx' })
        written.push(storedName)
        const attId = repo.addAttachment({
          recordId: id, uploaderId: user.id, originalName: path.basename(file.originalname).slice(0, 120), storedName,
          mimeType: type.mime, sizeBytes: file.buffer.length, purpose, isPublic,
        })
        audit(user, `${kind}.attachment_added`, id, { attachmentId: attId, purpose, isPublic })
        return attId
      }))()
      cache.invalidateAll()
      return out
    } catch (err) {
      for (const n of written) fs.rmSync(path.join(config.uploadDir, n), { force: true })
      throw err
    }
  }

  // ---- Map / public projection --------------------------------------------------------------
  function mapMarkers(user, filters, { view }) {
    // view 'public' => only public statuses. view 'private' => owner's own / staff scope, all statuses.
    const publicOnly = view === 'public'
    const scope = publicOnly ? { sql: '1 = 1', params: [] } : access.scopeClause(user, 'r')
    const f = { ...filters, hasCoordinates: true }
    if (publicOnly) f.publicStatuses = workflow.publicStatuses
    const { rows } = repo.list(scope, f, { noPaging: true, limit: 2000, sort: 'newest' })
    const ids = rows.map((r) => r.id)
    const updates = repo.latestPublicUpdates(ids)
    const images = repo.publicImages(ids)
    // Evidence images are only exposed for records that are publicly visible.
    return rows.map((r) => publicMarkerDto(r, workflow, {
      latestUpdate: updates.get(r.id),
      images: workflow.publicStatuses.includes(r.status) ? images.get(r.id) : undefined,
      canOpen: access.canViewRecord(user, r),
    }))
  }

  function citizenSummary(userId) {
    const counts = { open: 0, in_progress: 0, closed: 0, total: 0 }
    for (const row of repo.citizenCounts(userId)) {
      counts.total += row.n
      for (const [group, statuses] of Object.entries(workflow.citizenGroups)) if (statuses.includes(row.status)) counts[group] += row.n
    }
    return counts
  }

  return { create, list, get, transition, assign, addUpdate, patch, submitFeedback, addAttachments, mapMarkers, citizenSummary, loadVisible, repo, workflow }
}

module.exports = { createRecordService }
