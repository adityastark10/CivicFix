export type Kind = 'issue' | 'facility'
export type Role = 'citizen' | 'officer' | 'dept_admin' | 'super_admin'
export interface User { id: number; fullName: string; phone: string; email: string | null; role: Role; departmentId: number | null; departmentName: string | null }
export interface CategoryNode { id: number; code: string; name: string; icon: string; departmentId: number; children: { id: number; code: string; name: string }[] }
export interface Meta {
  departments: { id: number; code: string; name: string }[]
  localities: { id: number; city: string; name: string; latitude: number | null; longitude: number | null }[]
  issueCategories: CategoryNode[]
  facilityCategories: CategoryNode[]
  workflows: { issue: { statuses: Record<string, string>; publicStatuses: string[] }; facility: { statuses: Record<string, string>; publicStatuses: string[] } }
}
export interface RecordItem {
  id: number; reference: string; kind: Kind; title: string; description: string; status: string; statusLabel: string
  category: { id: number; name: string; code: string; parentName: string | null; icon: string }
  locality: { id: number; name: string; city: string }; locationText: string; landmark: string | null
  latitude: number | null; longitude: number | null; departmentName: string; createdAt: string; updatedAt: string; isDemo: boolean; assigned: boolean
  priority?: string; dueAt?: string | null; overdue?: boolean; feedback?: { rating: number; comment: string | null } | null; duplicateOfId?: number | null
  benefit?: string; decisionReason?: string | null; scheduledFor?: string | null
  assigneeId?: number | null; assigneeName?: string | null; citizenName?: string
}
export interface Transition { to: string; label: string; reason: 'required' | 'optional' | null; needsDuplicateOf: boolean; needsScheduledFor: boolean }
export interface RecordDetail extends RecordItem {
  history: { id: number; from: string | null; to: string; toLabel: string; reason: string | null; visibility: string; at: string; actorName: string; actorRole: string }[]
  updates: { id: number; body: string; visibility: string; at: string; authorName: string }[]
  attachments: { id: number; name: string; mimeType: string; purpose: string; isPublic: boolean }[]
  allowedTransitions: Transition[]; canAssign: boolean; awaitingFeedback?: boolean
  citizen?: { name: string; phone: string }; assignments?: { at: string; assignedTo: string; assignedBy: string }[]
  assignableStaff?: { id: number; name: string; role: string }[]
}
export interface Marker {
  kind: Kind; id: number; reference: string; title: string; category: { name: string; parentName: string | null; icon: string; code: string }
  status: string; statusLabel: string; latitude: number; longitude: number; place: string; locality: { id: number; name: string }
  createdAt: string; description: string; latestUpdate: { body: string; at: string } | null; imageIds: number[]; canOpen: boolean; isDemo: boolean
}
export interface Paged<T> { data: T[]; page: number; pageSize: number; total: number }
