// Workflow definitions for the two SEPARATE domains. All status rules live here as data so the
// services, policies, analytics and API docs share one source of truth. Clients never send
// arbitrary status strings: a requested status is checked against `transitions` below.
//
// actors: 'staff' = officer / dept_admin / super_admin within scope; 'citizen' = the record owner.
// reason: 'required' (min 5 chars) | 'optional'.
// publicReason: the reason is ALWAYS shown to the citizen (rejections/deferrals must explain themselves).

const issueWorkflow = {
  kind: 'issue',
  entityType: 'issue',
  initial: 'submitted',
  statuses: {
    submitted: 'Submitted',
    under_review: 'Under review',
    needs_information: 'Needs information',
    verified: 'Verified / assigned',
    in_progress: 'In progress',
    resolved: 'Resolved',
    closed: 'Closed',
    rejected: 'Rejected',
    duplicate: 'Duplicate',
    reopened: 'Reopened',
  },
  transitions: {
    submitted: { under_review: { actors: ['staff'] } },
    under_review: {
      needs_information: { actors: ['staff'], reason: 'required', publicReason: true },
      verified: { actors: ['staff'] },
      rejected: { actors: ['staff'], reason: 'required', publicReason: true },
      duplicate: { actors: ['staff'], reason: 'required', publicReason: true, needsDuplicateOf: true },
    },
    needs_information: {
      under_review: { actors: ['staff', 'citizen'], reason: 'optional' },
      rejected: { actors: ['staff'], reason: 'required', publicReason: true },
    },
    verified: { in_progress: { actors: ['staff'] } },
    in_progress: { resolved: { actors: ['staff'], reason: 'optional' } },
    resolved: {
      closed: { actors: ['staff', 'citizen'], reason: 'optional' },
      reopened: { actors: ['staff', 'citizen'], reason: 'required', publicReason: true },
    },
    closed: { reopened: { actors: ['staff', 'citizen'], reason: 'required', publicReason: true } },
    reopened: { under_review: { actors: ['staff'] }, in_progress: { actors: ['staff'] } },
    rejected: {},
    duplicate: {},
  },
  // Shown on the public map (never the unreviewed or rejected ones).
  publicStatuses: ['verified', 'in_progress', 'resolved', 'closed', 'reopened'],
  // "Open work" for overdue calculations.
  activeStatuses: ['submitted', 'under_review', 'needs_information', 'verified', 'in_progress', 'reopened'],
  // Citizen-facing grouping for "open / in progress / closed" counters.
  citizenGroups: {
    open: ['submitted', 'under_review', 'needs_information', 'verified', 'reopened'],
    in_progress: ['in_progress'],
    closed: ['resolved', 'closed', 'rejected', 'duplicate'],
  },
}

const facilityWorkflow = {
  kind: 'facility',
  entityType: 'facility',
  initial: 'submitted',
  statuses: {
    submitted: 'Submitted',
    under_review: 'Under review',
    needs_information: 'Needs information',
    approved: 'Approved (not yet scheduled)',
    rejected: 'Rejected',
    deferred: 'Deferred',
    scheduled: 'Scheduled',
    in_progress: 'Work in progress',
    implemented: 'Implemented',
    closed: 'Closed',
  },
  transitions: {
    submitted: { under_review: { actors: ['staff'] } },
    under_review: {
      needs_information: { actors: ['staff'], reason: 'required', publicReason: true },
      // Approval is a sanction decision only. It does NOT mean funded or scheduled.
      approved: { actors: ['staff'], reason: 'optional' },
      rejected: { actors: ['staff'], reason: 'required', publicReason: true },
      deferred: { actors: ['staff'], reason: 'required', publicReason: true },
    },
    needs_information: {
      under_review: { actors: ['staff', 'citizen'], reason: 'optional' },
      rejected: { actors: ['staff'], reason: 'required', publicReason: true },
    },
    deferred: { under_review: { actors: ['staff'] } },
    approved: { scheduled: { actors: ['staff'], needsScheduledFor: true } },
    scheduled: { in_progress: { actors: ['staff'] } },
    in_progress: { implemented: { actors: ['staff'], reason: 'optional' } },
    implemented: { closed: { actors: ['staff'] } },
    rejected: {},
    closed: {},
  },
  publicStatuses: ['approved', 'scheduled', 'in_progress', 'implemented', 'closed'],
  activeStatuses: ['submitted', 'under_review', 'needs_information', 'approved', 'scheduled', 'in_progress'],
  citizenGroups: {
    open: ['submitted', 'under_review', 'needs_information', 'approved', 'deferred', 'scheduled'],
    in_progress: ['in_progress'],
    closed: ['implemented', 'closed', 'rejected'],
  },
}

const REASON_MIN = 5

function describeAllowed(workflow, from, actorKind) {
  const options = workflow.transitions[from] || {}
  return Object.entries(options)
    .filter(([, spec]) => spec.actors.includes(actorKind))
    .map(([to, spec]) => ({
      to,
      label: workflow.statuses[to],
      reason: spec.reason || null,
      needsDuplicateOf: !!spec.needsDuplicateOf,
      needsScheduledFor: !!spec.needsScheduledFor,
    }))
}

module.exports = { issueWorkflow, facilityWorkflow, REASON_MIN, describeAllowed }
