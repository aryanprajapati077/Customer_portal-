import { randomUUID } from "crypto"
import { sql } from "@/lib/db"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { ADMIN_PENDING_COOKIE, verifyAdminPending } from "@/lib/admin-auth"
import { clientIpFromRequest } from "@/lib/rate-limit"
import type { AuditAction, AuditChange, AuditOutcome } from "@/lib/audit-log-types"

/**
 * Admin audit log. Every admin route that changes something is exported through withAudit(), which
 * records who did it, what record it touched and the old → new values. Rows are only ever inserted:
 * there is no route that edits or deletes them. Logging never blocks or fails the admin's request.
 */

type Json = Record<string, unknown>

export async function ensureAuditLogTable() {
  const g = globalThis as typeof globalThis & { __auditLogTable?: Promise<void> }
  if (!g.__auditLogTable) {
    g.__auditLogTable = (async () => {
      const ready = await sql.query<{ ok: boolean }>(`SELECT to_regclass('"AuditLog_area_idx"') IS NOT NULL AS ok`)
      if (ready[0]?.ok) return
      await sql.query(
        `CREATE TABLE IF NOT EXISTS "AuditLog" (
          "id" TEXT PRIMARY KEY,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "actorId" TEXT,
          "actorName" TEXT NOT NULL,
          "actorEmail" TEXT,
          "actorRole" TEXT,
          "action" TEXT NOT NULL,
          "area" TEXT NOT NULL,
          "summary" TEXT NOT NULL,
          "recordId" TEXT,
          "recordLabel" TEXT,
          "changes" JSONB NOT NULL DEFAULT '[]',
          "details" JSONB NOT NULL DEFAULT '{}',
          "outcome" TEXT NOT NULL DEFAULT 'success',
          "ip" TEXT,
          "userAgent" TEXT
        )`,
      )
      await sql.query(`CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog" ("createdAt" DESC)`)
      await sql.query(`CREATE INDEX IF NOT EXISTS "AuditLog_area_idx" ON "AuditLog" ("area")`)
    })().catch((e) => {
      g.__auditLogTable = undefined
      throw e
    })
  }
  await g.__auditLogTable
}

/* ---------- what each area touches ---------- */

type Ctx = { method: string; body: Json; query: URLSearchParams; res: Json }
type Area = {
  label: string
  /** Singular noun used in the summary, e.g. "customer". */
  noun: string
  /** Table whose rows are compared before and after. */
  table?: string
  /** Column holding the human-readable name of the record. */
  nameCol?: string
  /** Compare the whole (small) table instead of selected ids. */
  whole?: boolean
  /** Ids of the affected records; default is body.id / ?id=. */
  ids?: (c: Omit<Ctx, "res">, params: Json) => unknown[]
  /** Overrides the default Created / Updated / Deleted wording. Return null to skip logging. */
  describe?: (c: Ctx) => { action: AuditAction; summary: string } | null | undefined
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const send = (summary: string) => ({ action: "send" as const, summary })

const AREAS = {
  customers: { label: "Customers", noun: "customer", table: "Customer", nameCol: "companyName" },
  "customer-profile": {
    label: "Customers",
    noun: "customer price",
    table: "Customer",
    nameCol: "companyName",
    ids: (_c, params) => [params.id],
  },
  "welcome-emails": {
    label: "Customers",
    noun: "welcome email",
    table: "Customer",
    nameCol: "companyName",
    ids: ({ body }) => [body.customerId, ...list(body.customerIds)],
    describe: () => send("Sent welcome emails"),
  },
  "group-clients": {
    label: "Group Clients",
    noun: "group",
    table: "Customer",
    nameCol: "companyName",
    ids: ({ body }) => [body.customerId, body.groupId],
    describe: ({ body }) => {
      switch (body.action) {
        case "addLocation":
          return { action: "update", summary: "Added location to group" }
        case "removeLocation":
          return { action: "update", summary: "Removed location from group" }
        case "updatePocs":
          return { action: "update", summary: "Updated group POCs" }
        case "updateLogo":
          return { action: "update", summary: "Updated group logo" }
        case "deleteGroup":
          return { action: "delete", summary: "Deleted group" }
        case "sendWelcome":
        case "resendWelcome":
          return send("Sent group welcome email")
      }
    },
  },
  "kr-unlock": {
    label: "KR Credits",
    noun: "KR credits lock",
    table: "Customer",
    nameCol: "companyName",
    ids: ({ body }) => [body.customerId],
    describe: ({ body }) => ({
      action: "update",
      summary: body.unlock === false ? "Closed KR unlock request" : "Unlocked KR credits",
    }),
  },
  "kr-claim-reminder": {
    label: "KR Credits",
    noun: "KR claim reminder",
    table: "Customer",
    nameCol: "companyName",
    ids: ({ body }) => [body.customerId],
    describe: () => send("Sent KR claim reminder"),
  },
  collections: { label: "Collections", noun: "collection", table: "Collection" },
  "reverify-collections": {
    label: "Collections",
    noun: "collection",
    table: "Collection",
    ids: ({ body }) => [body.id, ...list(body.ids)],
    describe: () => ({ action: "update", summary: "Verified collections" }),
  },
  "lsu-teams": {
    label: "Dropdowns",
    noun: "LSU team",
    table: "LsuTeam",
    nameCol: "lsuName",
    describe: ({ body }) =>
      body.action === "syncFromSheets" ? { action: "update", summary: "Synced LSU teams from sheet" } : undefined,
  },
  "operations-managers": {
    label: "Dropdowns",
    noun: "operations manager",
    table: "OperationsManager",
    nameCol: "name",
    describe: ({ body }) =>
      body.action === "syncFromCustomers"
        ? { action: "update", summary: "Synced operations managers from customers" }
        : undefined,
  },
  "lsu-assignments": {
    label: "LSU Assign",
    noun: "LSU assignment",
    table: "LsuAssignment",
    nameCol: "lsuName",
    whole: true,
    describe: () => ({ action: "update", summary: "Saved LSU assignments" }),
  },
  "lsu-waste": { label: "LSU's Waste", noun: "LSU pickup", table: "LsuReversePickup", nameCol: "lsuName" },
  renewals: {
    label: "Renewals",
    noun: "renewal email",
    table: "Customer",
    nameCol: "companyName",
    ids: ({ body }) => list(body.customerIds),
    describe: () => send("Sent renewal emails"),
  },
  "renewal-reminders": {
    label: "Renewals",
    noun: "renewal reminder",
    describe: ({ body }) => (body.dryRun ? null : send("Ran renewal reminders")),
  },
  "renewal-responses": {
    label: "Renewals",
    noun: "renewal response",
    table: "RenewalResponse",
    nameCol: "companyName",
  },
  reports: {
    label: "Reports & Email",
    noun: "report",
    table: "Report",
    nameCol: "title",
    describe: ({ body }) => {
      if (body.action === "send-job-status") return null // the page polls this
      if (body.action === "generate-monthly") return { action: "create", summary: "Generated monthly reports" }
      if (body.action === "send-reports") {
        return send(body.customerId ? "Sent ESG report" : "Sent ESG reports to all eligible clients")
      }
    },
  },
  newsletter: { label: "Newsletter", noun: "newsletter", describe: () => send("Sent newsletter") },
  "email-templates": {
    label: "Email Templates",
    noun: "email template",
    table: "EmailTemplate",
    nameCol: "id",
    ids: ({ body }) => [body.id || body.templateId || "esg_report"],
  },
  "email-settings": {
    label: "Email On/Off",
    noun: "email switch",
    table: "EmailToggle",
    nameCol: "id",
    describe: ({ body }) => ({
      action: "update",
      summary: body.enabled ? "Turned email on" : "Turned email off",
    }),
  },
  "email-deliveries": {
    label: "Email Status",
    noun: "email issue",
    table: "EmailDeliveryLog",
    nameCol: "email",
    describe: () => ({ action: "update", summary: "Resolved email issue" }),
  },
  notifications: { label: "Notifications", noun: "notification", table: "Notification", nameCol: "title" },
  certificates: {
    label: "Certificates",
    noun: "certificate",
    describe: ({ res }) => (res.emailed ? send("Emailed certificate") : null), // otherwise only a download
  },
  presets: { label: "Presets", noun: "preset", table: "SignPreset", nameCol: "name" },
  "preset-logos": { label: "Presets", noun: "preset logo", table: "SignLogo", nameCol: "name" },
  "preset-history": {
    label: "Presets",
    noun: "design",
    table: "SignHistory",
    nameCol: "title",
    describe: ({ method }) => (method === "PATCH" ? { action: "update", summary: "Approved design" } : undefined),
  },
  products: { label: "Shop Products", noun: "product", table: "Product", nameCol: "name" },
  orders: { label: "Shop Orders", noun: "order", table: "ShopOrder" },
  quotations: { label: "Quotations", noun: "quotation", table: "Quotation", nameCol: "piNo" },
  "quotation-clients": {
    label: "Quotations",
    noun: "quotation client",
    table: "QuotationClient",
    describe: ({ method }) =>
      method === "POST" ? { action: "update", summary: "Saved quotation client" } : undefined,
  },
  "quotation-templates": {
    label: "Quotations",
    noun: "quotation template",
    table: "QuotationTemplate",
    nameCol: "name",
  },
  "preservice-proposals": {
    label: "Pre-Service Proposal",
    noun: "pre-service proposal",
    table: "PreServiceProposal",
    nameCol: "name",
  },
  support: { label: "Support Tickets", noun: "ticket", table: "SupportTicket", nameCol: "subject" },
  vault: {
    label: "Vault",
    noun: "vault file",
    table: "VaultFile",
    nameCol: "name",
    describe: ({ method, body, query, res }) => {
      if (method === "POST") {
        if (res.received) return null // one piece of a bigger upload; the last piece is logged
        return { action: "create", summary: "Uploaded vault file" }
      }
      if (body.action === "create-folder") return { action: "create", summary: "Created vault folder" }
      if (body.action === "move") return { action: "update", summary: "Moved vault file" }
      if (method === "DELETE" && !query.get("id")) return { action: "delete", summary: "Deleted vault folder" }
    },
  },
  "vault-document": {
    label: "Vault",
    noun: "vault file",
    table: "VaultFile",
    nameCol: "name",
    ids: () => [],
    describe: () => ({ action: "create", summary: "Saved document to vault" }),
  },
  users: { label: "Admin Users", noun: "admin user", table: "AdminUser", nameCol: "email" },
  authenticator: {
    label: "Sign-in & Security",
    noun: "authenticator",
    describe: ({ body }) => ({
      action: "security",
      summary:
        body.action === "enable"
          ? "Turned on authenticator"
          : body.action === "disable"
            ? "Turned off authenticator"
            : "Started authenticator setup",
    }),
  },
} satisfies Record<string, Area>

export type AuditArea = keyof typeof AREAS
const AUTH_LABEL = "Sign-in & Security"
export const AUDIT_AREA_LABELS = [...new Set(Object.values(AREAS).map((a) => a.label))].sort()

/* ---------- cleaning and comparing ---------- */

const SECRET = /pass(word|code)|secret|token|otp|hash$|^code$/i
const NOISE = new Set(["id", "updatedAt", "createdAt"])
const MAX_TEXT = 300
const MAX_CHANGES = 200
const MAX_IDS = 100

function short(v: unknown): unknown {
  if (v == null || typeof v === "number" || typeof v === "boolean") return v ?? null
  const s = typeof v === "string" ? v : JSON.stringify(v)
  if (/^data:/.test(s)) return "(image)"
  return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s
}

function asObject(v: unknown): Json | null {
  let o = v
  if (typeof v === "string" && v.startsWith("{")) {
    try {
      o = JSON.parse(v)
    } catch {
      return null
    }
  }
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Json) : null
}

const blank = (v: unknown) => v == null || v === ""

export function diffRecords(before: Json | undefined, after: Json | undefined, prefix = ""): AuditChange[] {
  const out: AuditChange[] = []
  for (const key of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    if (!prefix && NOISE.has(key)) continue
    const a = before?.[key]
    const b = after?.[key]
    if ((blank(a) && blank(b)) || JSON.stringify(a) === JSON.stringify(b)) continue
    const field = prefix + key
    if (SECRET.test(key) && typeof (a ?? b) !== "boolean") {
      out.push({ field, from: blank(a) ? null : "(hidden)", to: blank(b) ? null : "(hidden, changed)" })
      continue
    }
    // Settings stored as one JSON blob (quotation config, templates): show the parts that changed.
    const ao = asObject(a)
    const bo = asObject(b)
    if ((ao || bo) && (ao || blank(a)) && (bo || blank(b)) && prefix.split(".").length < 4) {
      out.push(...diffRecords(ao || {}, bo || {}, `${field}.`))
      continue
    }
    out.push({ field, from: short(a), to: short(b) })
  }
  return out
}

/** Request values worth keeping when there is no before/after to compare. */
export function cleanDetails(input: Json): Json {
  const out: Json = {}
  for (const [k, v] of Object.entries(input)) {
    if (blank(v) || SECRET.test(k)) continue
    if (Array.isArray(v)) {
      out[k] = v.every((x) => typeof x === "string") ? short(v.join(", ")) : `${v.length} items`
    } else if (typeof v === "object") {
      continue
    } else out[k] = short(v)
  }
  return out
}

async function snapshot(area: Area, ids: string[]): Promise<Map<string, Json>> {
  const rows = new Map<string, Json>()
  if (!area.table || (!area.whole && !ids.length)) return rows
  try {
    // Table names come only from AREAS above, never from the request.
    const found = await sql.query<{ id: string; row: Json }>(
      `SELECT id, to_jsonb(t) AS row FROM "${area.table}" t ${area.whole ? "" : "WHERE id = ANY($1::text[])"}`,
      area.whole ? [] : [ids],
    )
    for (const r of found) rows.set(String(r.id), r.row)
  } catch (e) {
    // The table may not exist until its route first runs.
    if ((e as { code?: string }).code !== "42P01") console.error("Audit snapshot failed:", e)
  }
  return rows
}

/** Ids of newly created records, taken from the route's own reply. */
function idsFromReply(res: Json): string[] {
  if (typeof res.id === "string") return [res.id]
  return Object.values(res)
    .flatMap((v) => (Array.isArray(v) ? v : [v]))
    .map((v) => (v && typeof v === "object" ? (v as Json).id : null))
    .filter((id): id is string => typeof id === "string")
}

/* ---------- writing ---------- */

export type AuditEntry = {
  actor?: { id?: string | null; name?: string | null; email?: string | null; role?: string | null } | null
  action: AuditAction
  area: string
  summary: string
  recordId?: string | null
  recordLabel?: string | null
  changes?: AuditChange[]
  details?: Json
  outcome?: AuditOutcome
}

export async function writeAudit(request: Request, e: AuditEntry): Promise<void> {
  try {
    await ensureAuditLogTable()
    await sql.query(
      `INSERT INTO "AuditLog" ("id","actorId","actorName","actorEmail","actorRole","action","area","summary",
         "recordId","recordLabel","changes","details","outcome","ip","userAgent")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$14,$15)`,
      [
        randomUUID(),
        e.actor?.id || null,
        e.actor?.name || e.actor?.email || "Unknown",
        e.actor?.email || null,
        e.actor?.role || null,
        e.action,
        e.area,
        e.summary,
        e.recordId || null,
        e.recordLabel?.slice(0, 300) || null,
        JSON.stringify((e.changes || []).slice(0, MAX_CHANGES)),
        JSON.stringify(e.details || {}),
        e.outcome || "success",
        clientIpFromRequest(request).slice(0, 60),
        (request.headers.get("user-agent") || "").slice(0, 300) || null,
      ],
    )
  } catch (err) {
    console.error("Audit log write failed:", e.area, e.summary, err)
  }
}

async function readBody(copy: Request | null): Promise<Json> {
  if (!copy) return {}
  try {
    if ((copy.headers.get("content-type") || "").includes("multipart/form-data")) {
      const out: Json = {}
      for (const [k, v] of (await copy.formData()).entries()) {
        out[k] = typeof v === "string" ? v : v.name
      }
      return out
    }
    const v = await copy.json()
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {}
  } catch {
    return {}
  }
}

async function readReply(res: Response): Promise<Json> {
  if (!(res.headers.get("content-type") || "").includes("application/json")) return {}
  try {
    return ((await res.clone().json()) as Json) || {}
  } catch {
    return {}
  }
}

const DEFAULTS: Record<string, { action: AuditAction; verb: string }> = {
  POST: { action: "create", verb: "Created" },
  PUT: { action: "update", verb: "Updated" },
  PATCH: { action: "update", verb: "Updated" },
  DELETE: { action: "delete", verb: "Deleted" },
}

/** Wraps an admin route handler so the change it makes is recorded. */
export function withAudit<R extends Request, A extends unknown[]>(
  areaKey: AuditArea,
  handler: (request: R, ...rest: A) => Promise<Response>,
) {
  return async (request: R, ...rest: A): Promise<Response> => {
    const area: Area = AREAS[areaKey]
    const method = request.method
    let actor: Awaited<ReturnType<typeof requireAdminSession>> = null
    let ids: string[] = []
    let before = new Map<string, Json>()
    let body: Json = {}
    const query = new URL(request.url).searchParams
    try {
      actor = await requireAdminSession(request)
      if (actor) {
        body = await readBody(request.body ? request.clone() : null)
        const params = (await (rest[0] as { params?: Promise<Json> } | undefined)?.params) || {}
        const raw = area.ids ? area.ids({ method, body, query }, params) : [body.id || query.get("id")]
        ids = [...new Set(raw.filter(Boolean).map(String))].slice(0, MAX_IDS)
        before = await snapshot(area, ids)
      }
    } catch (e) {
      console.error("Audit log could not prepare:", areaKey, e)
    }

    const response = await handler(request, ...rest)
    if (!actor) return response

    try {
      const res = await readReply(response)
      const said = area.describe?.({ method, body, query, res })
      if (said === null) return response

      const ok = response.ok && res.success !== false
      // A new record has an id only in the reply (a customer may also be sent with a chosen id).
      const creating = (said?.action || DEFAULTS[method]?.action) === "create"
      if (ok && method === "POST" && !before.size && (creating || typeof res.id === "string")) {
        ids = [...new Set([...ids, ...idsFromReply(res)])].slice(0, MAX_IDS)
      }
      const after = await snapshot(area, ids)
      const changed: { id: string; changes: AuditChange[] }[] = []
      for (const id of new Set([...before.keys(), ...after.keys()])) {
        // Old values unknown: don't make an existing record look newly filled in.
        if (!before.has(id) && !creating && !area.whole) continue
        const changes = diffRecords(before.get(id), after.get(id))
        if (changes.length) changed.push({ id, changes })
      }

      // Ordinary rejected input ("name is required") changed nothing, so it is not worth a row.
      const denied = response.status === 401 || response.status === 403
      if (!ok && !changed.length && !denied && response.status < 500) return response

      const nameOf = (id: string) => {
        const row = after.get(id) || before.get(id)
        const name = area.nameCol ? row?.[area.nameCol] : row?.customerId
        return typeof name === "string" && name !== id ? name : null
      }
      const label = (id: string) => [id, nameOf(id)].filter(Boolean).join(" · ")
      const touched = changed.length === 1 ? [changed[0].id] : ids
      const one = touched.length === 1 ? touched[0] : null
      const d = DEFAULTS[method] || DEFAULTS.PATCH
      const did = said?.summary || `${d.verb} ${area.noun}`
      const summary = ok ? did : `Attempt: ${did}`

      await writeAudit(request, {
        actor,
        action: said?.action || d.action,
        area: area.label,
        summary: touched.length > 1 ? `${summary} (${touched.length})` : summary,
        recordId: one || (typeof body.customerId === "string" ? body.customerId : query.get("customerId")),
        recordLabel: one ? nameOf(one) : touched.slice(0, 10).map(label).join(", ") || null,
        changes: changed.flatMap((c) =>
          changed.length > 1 ? c.changes.map((x) => ({ ...x, record: label(c.id) })) : c.changes,
        ),
        details: changed.length
          ? {}
          : {
              ...cleanDetails({ ...Object.fromEntries(query), ...body }),
              ...cleanDetails({ sent: res.sent, queued: res.queued, failed: res.failed, total: res.total }),
              ...(ok ? {} : cleanDetails({ error: res.error })),
            },
        outcome: ok ? "success" : denied ? "denied" : "failed",
      })
    } catch (e) {
      console.error("Audit log could not record:", areaKey, e)
    }
    return response
  }
}

type AuthStep = "login" | "2fa" | "logout" | "forgot-password" | "reset-password"

/** Same idea for the sign-in routes, which run before there is a signed-in admin. */
export function withAuthAudit<R extends Request>(step: AuthStep, handler: (request: R) => Promise<Response>) {
  return async (request: R): Promise<Response> => {
    let body: Json = {}
    let actor: AuditEntry["actor"] = null
    try {
      if (step === "logout") actor = await requireAdminSession(request)
      else body = await readBody(request.clone())
    } catch (e) {
      console.error("Audit log could not prepare:", step, e)
    }

    const response = await handler(request)

    try {
      const res = await readReply(response)
      const ok = response.ok && res.success !== false
      const log = (action: AuditAction, summary: string, outcome: AuditOutcome = "success") =>
        writeAudit(request, {
          actor,
          action,
          area: AUTH_LABEL,
          summary,
          outcome,
          details: ok ? {} : cleanDetails({ error: res.error }),
        })

      if (step === "logout") {
        if (actor) await log("logout", "Signed out")
        return response
      }
      const signedIn = res.admin as Json | undefined
      const email = String(signedIn?.email || body.email || "")
        .toLowerCase()
        .trim()
        .slice(0, 200)
      const pendingId =
        step === "2fa"
          ? await verifyAdminPending(
              (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${ADMIN_PENDING_COOKIE}=([^;]+)`))?.[1],
            )
          : null
      const known = await sql.query<{ id: string; name: string; email: string; role: string }>(
        `SELECT id, name, email, role FROM "AdminUser" WHERE id = $1 OR email = $2 LIMIT 1`,
        [String(signedIn?.id || pendingId || ""), email],
      )
      actor = known[0] || { email }

      if (step === "login" || step === "2fa") {
        if (ok) await log("login", "Signed in")
        else if (response.status === 401) await log("login", "Failed sign-in", "failed")
      } else if (step === "forgot-password") {
        if (ok && known[0]) await log("security", "Requested password reset code")
      } else if (ok) {
        await log("security", "Reset password")
      }
    } catch (e) {
      console.error("Audit log could not record:", step, e)
    }
    return response
  }
}
