import { type NextRequest, NextResponse } from "next/server"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { hasAdminPermission } from "@/lib/admin-permissions"
import { sql } from "@/lib/db"
import { ensureServiceAmountColumns, getCustomerProfile } from "@/lib/customer-profile"
import { withAudit } from "@/lib/audit-log"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ id: string }> }
const fail = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status })

async function auth(request: NextRequest) {
  const session = await requireAdminSession(request)
  if (!session) return { res: fail("Unauthorized", 401) }
  if (!hasAdminPermission(session.role, session.permissions, "customers")) return { res: fail("Forbidden", 403) }
  return { session }
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const a = await auth(request)
  if (a.res) return a.res
  const { id } = await params
  try {
    const profile = await getCustomerProfile(id, {
      includeVault: hasAdminPermission(a.session.role, a.session.permissions, "vault"),
    })
    if (!profile) return fail("Customer not found", 404)
    return NextResponse.json({ success: true, profile })
  } catch (e) {
    console.error("Customer profile GET error:", e)
    return fail("Server error", 500)
  }
}

/** Update the sales fields shown on the profile: service amount and its note. */
async function handlePATCH(request: NextRequest, { params }: Ctx) {
  const a = await auth(request)
  if (a.res) return a.res
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { serviceAmount?: unknown; serviceAmountNote?: unknown } | null
  if (!body) return fail("Invalid body")
  const raw = body.serviceAmount
  let amount: number | null = null
  if (raw !== null && raw !== undefined && String(raw).trim() !== "") {
    amount = Number(String(raw).replace(/[,₹\s]/g, ""))
    if (!Number.isFinite(amount) || amount < 0) return fail("Price must be a positive number")
  }
  const note = String(body.serviceAmountNote ?? "").trim().slice(0, 300) || null
  try {
    await ensureServiceAmountColumns()
    const rows = await sql.query(
      `UPDATE "Customer" SET "serviceAmount" = $2, "serviceAmountNote" = $3, "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = $1 RETURNING id`,
      [id, amount, note],
    )
    if (!rows.length) return fail("Customer not found", 404)
    return NextResponse.json({ success: true, serviceAmount: amount, serviceAmountNote: note })
  } catch (e) {
    console.error("Customer profile PATCH error:", e)
    return fail("Server error", 500)
  }
}

export const PATCH = withAudit("customer-profile", handlePATCH)
