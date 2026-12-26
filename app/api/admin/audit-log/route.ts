import { type NextRequest, NextResponse } from "next/server"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { requireSuperAdmin } from "@/lib/admin-auth"
import { AUDIT_AREA_LABELS, ensureAuditLogTable } from "@/lib/audit-log"
import type { AuditRow } from "@/lib/audit-log-types"
import { sql } from "@/lib/db"

export const dynamic = "force-dynamic"

const TAKE = 50
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Super admin only, read only. */
export async function GET(request: NextRequest) {
  try {
    const session = await requireAdminSession(request)
    if (!session) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    if (!requireSuperAdmin(session)) {
      return NextResponse.json({ success: false, error: "Only super admins can see the audit log" }, { status: 403 })
    }
    await ensureAuditLogTable()

    const sp = request.nextUrl.searchParams
    const where: string[] = []
    const values: unknown[] = []
    const add = (clause: string, value: unknown) => {
      values.push(value)
      where.push(clause.replaceAll("?", `$${values.length}`))
    }
    const from = sp.get("from") || ""
    const to = sp.get("to") || ""
    // Dates are picked in India time.
    if (DATE.test(from)) add(`"createdAt" >= (?::date)::timestamp AT TIME ZONE 'Asia/Kolkata'`, from)
    if (DATE.test(to)) add(`"createdAt" < (?::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'`, to)
    for (const [param, col] of [["actor", "actorEmail"], ["area", "area"], ["action", "action"]] as const) {
      const v = sp.get(param)
      if (v && v !== "all") add(`"${col}" = ?`, v)
    }
    const q = (sp.get("q") || "").trim().slice(0, 100)
    if (q) {
      add(
        `CONCAT_WS(' ', "summary", "recordId", "recordLabel", "actorName", "actorEmail", "changes"::text, "details"::text) ILIKE ?`,
        `%${q.replace(/[\\%_]/g, "\\$&")}%`,
      )
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : ""
    const offset = Math.max(0, Math.floor(Number(sp.get("offset")) || 0))

    const [rows, count, actors] = await Promise.all([
      sql.query<AuditRow>(
        `SELECT "id","createdAt","actorName","actorEmail","actorRole","action","area","summary","recordId",
                "recordLabel","changes","details","outcome","ip","userAgent"
         FROM "AuditLog" ${clause} ORDER BY "createdAt" DESC, "id" LIMIT ${TAKE} OFFSET ${offset}`,
        values,
      ),
      sql.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM "AuditLog" ${clause}`, values),
      sql.query<{ email: string; name: string }>(`SELECT email, name FROM "AdminUser" ORDER BY name`),
    ])
    return NextResponse.json(
      { success: true, rows, total: count[0]?.n || 0, take: TAKE, actors, areas: AUDIT_AREA_LABELS },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (error) {
    console.error("Audit log GET error:", error)
    return NextResponse.json({ success: false, error: "Could not load the audit log" }, { status: 500 })
  }
}
