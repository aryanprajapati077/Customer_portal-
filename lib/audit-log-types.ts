/** Shared by the server recorder and the admin page (no server imports here). */

export const AUDIT_ACTIONS = {
  create: "Created",
  update: "Updated",
  delete: "Deleted",
  send: "Email sent",
  login: "Sign-in",
  logout: "Sign-out",
  security: "Security",
} as const

export type AuditAction = keyof typeof AUDIT_ACTIONS
export type AuditOutcome = "success" | "failed" | "denied"
export type AuditChange = { field: string; from: unknown; to: unknown; record?: string }

export type AuditRow = {
  id: string
  createdAt: string
  actorName: string
  actorEmail: string | null
  actorRole: string | null
  action: AuditAction
  area: string
  summary: string
  recordId: string | null
  recordLabel: string | null
  changes: AuditChange[]
  details: Record<string, unknown>
  outcome: AuditOutcome
  ip: string | null
  userAgent: string | null
}
