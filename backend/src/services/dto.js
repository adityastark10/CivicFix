// Shapes database rows into API responses. This is where privacy is enforced for output:
// citizens never receive staff-only fields; contact details only go to in-scope staff.
const { isStaff } = require('../policies/access')

function baseDto(row, workflow, viewer) {
  const staff = isStaff(viewer)
  const active = workflow.activeStatuses.includes(row.status)
  const dto = {
    id: row.id,
    reference: row.reference,
    kind: workflow.kind,
    title: row.title,
    description: row.description,
    status: row.status,
    statusLabel: workflow.statuses[row.status],
    category: {
      id: row.category_id, name: row.category_name, code: row.category_code,
      parentName: row.parent_category_name || null, icon: row.category_icon,
    },
    locality: { id: row.locality_id, name: row.locality_name, city: row.locality_city },
    locationText: row.location_text,
    landmark: row.landmark,
    latitude: row.latitude,
    longitude: row.longitude,
    locationSource: row.location_source,
    departmentName: row.department_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isDemo: !!row.is_demo,
    assigned: !!row.assigned_to,
  }
  if (workflow.kind === 'issue') {
    Object.assign(dto, {
      priority: row.priority, dueAt: row.due_at,
      overdue: !!(active && row.due_at && row.due_at < new Date().toISOString()),
      firstReviewedAt: row.first_reviewed_at, resolvedAt: row.resolved_at, closedAt: row.closed_at,
      duplicateOfId: row.duplicate_of,
      feedback: row.feedback_rating ? { rating: row.feedback_rating, comment: row.feedback_comment } : null,
    })
  } else {
    Object.assign(dto, {
      benefit: row.benefit, decisionReason: row.decision_reason, decidedAt: row.decided_at,
      scheduledFor: row.scheduled_for, implementedAt: row.implemented_at, closedAt: row.closed_at,
    })
  }
  if (staff) {
    dto.assigneeId = row.assigned_to
    dto.assigneeName = row.assignee_name
    dto.citizenName = row.citizen_name
  }
  return dto
}

// Public/map projection: NO contact data, NO internal notes, coordinates rounded (~11 m).
function publicMarkerDto(row, workflow, { latestUpdate, images, canOpen }) {
  const round = (n) => Math.round(n * 10000) / 10000
  return {
    kind: workflow.kind,
    id: row.id,
    reference: row.reference,
    title: row.title,
    category: { name: row.category_name, parentName: row.parent_category_name || null, icon: row.category_icon, code: row.parent_category_code || row.category_code },
    status: row.status,
    statusLabel: workflow.statuses[row.status],
    latitude: round(row.latitude),
    longitude: round(row.longitude),
    // Approximate place only: landmark and locality. The free-text address stays private.
    place: [row.landmark, row.locality_name].filter(Boolean).join(', '),
    locality: { id: row.locality_id, name: row.locality_name },
    createdAt: row.created_at,
    description: row.description.length > 280 ? `${row.description.slice(0, 277)}...` : row.description,
    latestUpdate: latestUpdate ? { body: latestUpdate.body, at: latestUpdate.created_at } : null,
    imageIds: images || [],
    canOpen: !!canOpen,
    isDemo: !!row.is_demo,
  }
}

module.exports = { baseDto, publicMarkerDto }
