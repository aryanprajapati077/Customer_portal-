import { type NextRequest, NextResponse } from "next/server"
import { randomUUID } from "crypto"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { hasAdminPermission } from "@/lib/admin-permissions"
import { sql } from "@/lib/db"
import { coerceContent } from "@/lib/quotation-content"
import { ensureQuotationTemplateTable } from "@/lib/quotation-store"
import { withAudit } from "@/lib/audit-log"

async function auth(request: NextRequest) {
  const session = await requireAdminSession(request)
  if (!session) return { res: NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 }) }
  if (!hasAdminPermission(session.role, session.permissions, "quotations")) {
    return { res: NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 }) }
  }
  return { session }
}
const fail = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status })

type Row = { id: string; name: string; content: string; isDefault: boolean; createdBy: string | null; updatedAt: string }

/** All saved document templates (default first). */
export async function GET(request: NextRequest) {
  const a = await auth(request)
  if (a.res) return a.res
  try {
    await ensureQuotationTemplateTable()
    const rows = await sql.query<Row>(
      `SELECT "id","name","content","isDefault","createdBy","updatedAt" FROM "QuotationTemplate" ORDER BY "isDefault" DESC, LOWER("name")`,
    )
    const templates = rows.map((r) => {
      let content = null
      try { content = coerceContent(JSON.parse(r.content)) } catch { /* broken row */ }
      return { id: r.id, name: r.name, isDefault: r.isDefault, createdBy: r.createdBy, updatedAt: r.updatedAt, content }
    })
    return NextResponse.json({ success: true, templates: templates.filter((t) => t.content) })
  } catch (e) {
    console.error("Quotation templates GET error:", e)
    return fail("Server error", 500)
  }
}

/**
 * Create (no id) or update (id) a template.
 * Body: { id?, name?, content?, isDefault? } — on update, only the fields sent change.
 */
async function handlePOST(request: NextRequest) {
  const a = await auth(request)
  if (a.res) return a.res
  try {
    const body = await request.json()
    const id = typeof body.id === "string" && body.id ? body.id : null
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : ""
    const content = body.content === undefined ? undefined : coerceContent(body.content)
    if (body.content !== undefined && !content) return fail("Template content is missing")
    await ensureQuotationTemplateTable()

    if (!id) {
      if (!name) return fail("Template name is required")
      if (!content) return fail("Template content is missing")
      const dup = await sql.query(`SELECT 1 FROM "QuotationTemplate" WHERE LOWER("name") = LOWER($1)`, [name])
      if (dup.length) return fail(`A template named "${name}" already exists`)
      const newId = randomUUID()
      await sql.query(
        `INSERT INTO "QuotationTemplate" ("id","name","content","createdBy") VALUES ($1,$2,$3,$4)`,
        [newId, name, JSON.stringify(content), a.session!.email],
      )
      return NextResponse.json({ success: true, id: newId })
    }

    if (name) {
      const dup = await sql.query(`SELECT 1 FROM "QuotationTemplate" WHERE LOWER("name") = LOWER($1) AND "id" <> $2`, [name, id])
      if (dup.length) return fail(`A template named "${name}" already exists`)
    }
    // Only one default template at a time.
    if (body.isDefault === true) await sql.query(`UPDATE "QuotationTemplate" SET "isDefault" = false WHERE "id" <> $1`, [id])
    const rows = await sql.query(
      `UPDATE "QuotationTemplate" SET
         "name" = COALESCE($2, "name"),
         "content" = COALESCE($3, "content"),
         "isDefault" = COALESCE($4, "isDefault"),
         "updatedAt" = NOW()
       WHERE "id" = $1 RETURNING "id"`,
      [id, name || null, content ? JSON.stringify(content) : null, typeof body.isDefault === "boolean" ? body.isDefault : null],
    )
    if (!rows[0]) return fail("Template not found", 404)
    return NextResponse.json({ success: true, id })
  } catch (e) {
    console.error("Quotation templates POST error:", e)
    return fail("Server error", 500)
  }
}

async function handleDELETE(request: NextRequest) {
  const a = await auth(request)
  if (a.res) return a.res
  try {
    const id = request.nextUrl.searchParams.get("id")
    if (!id) return fail("id is required")
    await ensureQuotationTemplateTable()
    await sql.query(`DELETE FROM "QuotationTemplate" WHERE "id" = $1`, [id])
    return NextResponse.json({ success: true })
  } catch (e) {
    console.error("Quotation templates DELETE error:", e)
    return fail("Server error", 500)
  }
}

export const POST = withAudit("quotation-templates", handlePOST)
export const DELETE = withAudit("quotation-templates", handleDELETE)
