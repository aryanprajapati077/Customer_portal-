import { type NextRequest, NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { sendNotificationEmail } from "@/lib/send-notification-email"
import { formatPortalDate } from "@/lib/portal-metrics"
import { computeContractRenewalWindow } from "@/lib/admin-permissions"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { hasAdminPermission } from "@/lib/admin-permissions"
import { resolveRenewalRecipients } from "@/lib/report-recipients"
import { ensureRenewalCtaPointsToPublicPage } from "@/lib/renewal-response"
import { deriveServiceStatusFromContractEnd, normalizeServiceStatus } from "@/lib/service-status"
import { syncServiceStatusesFromContractDates } from "@/lib/service-renewal-reminders"
import { withAudit } from "@/lib/audit-log"

async function ensureCols() {
  await sql.query(`
    ALTER TABLE "Customer"
      ADD COLUMN IF NOT EXISTS "serviceStatus" TEXT DEFAULT 'ACTIVE',
      ADD COLUMN IF NOT EXISTS "contractEndDate" TIMESTAMP(3),
      ADD COLUMN IF NOT EXISTS "serviceStartDate" TIMESTAMP(3),
      ADD COLUMN IF NOT EXISTS "isGroup" BOOLEAN DEFAULT false
  `)
  await sql.query(`
    UPDATE "Customer"
    SET "contractEndDate" = COALESCE("serviceStartDate", "joinDate") + INTERVAL '1 year',
        "updatedAt" = CURRENT_TIMESTAMP
    WHERE "contractEndDate" IS NULL
      AND COALESCE("serviceStartDate", "joinDate") IS NOT NULL
      AND COALESCE("isGroup", false) = false
  `)
  // Allow same login email across locations (same person / shared POC)
  await sql.query(`ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_email_key"`)
  await sql.query(`DROP INDEX IF EXISTS "Customer_email_key"`)
  await ensureRenewalCtaPointsToPublicPage()
}

type CustomerRenewalSource = {
  id: string
  companyName: string
  email: string
  primaryPocEmail?: string | null
  primaryPocEmailEnabled?: boolean | null
  primaryPocStatus?: string | null
  collectionPocs?: string | null
  primaryPocName?: string | null
  contactPerson?: string | null
  lsuName?: string | null
  city?: string | null
  status: string
  serviceStatus?: string | null
  contractEndDate: string | Date | null
  serviceStartDate: string | Date | null
  joinDate?: string | Date | null
}

function buildRenewalRow(c: CustomerRenewalSource, asOf: Date) {
  if (!c.contractEndDate) return null

  const window = computeContractRenewalWindow(c.contractEndDate, asOf)
  if (!window) return null

  return {
    id: c.id,
    companyName: c.companyName,
    email: c.email,
    primaryPocEmail: c.primaryPocEmail,
    primaryPocName: c.primaryPocName,
    contactPerson: c.contactPerson,
    lsuName: c.lsuName,
    city: c.city,
    status: c.status,
    serviceStatus: c.serviceStatus,
    contractEndDate: window.nextRenewalDate.toISOString(),
    contractRenewalDate: window.nextRenewalDate.toISOString(),
    serviceStartDate: c.serviceStartDate || c.joinDate || null,
    daysLeft: window.daysLeft,
    isOverdue: window.isOverdue,
  }
}

async function requireRenewalsAdmin(request: NextRequest) {
  const session = await requireAdminSession(request)
  if (!session) {
    return { ok: false as const, response: NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 }) }
  }
  if (!hasAdminPermission(session.role, session.permissions, "renewals")) {
    return { ok: false as const, response: NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 }) }
  }
  return { ok: true as const, session }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireRenewalsAdmin(request)
    if (!auth.ok) return auth.response

    await ensureCols()
    // Always re-align serviceStatus from contractEndDate before listing.
    await syncServiceStatusesFromContractDates()
    const asOf = new Date()

    const customers = (await sql`
      SELECT id, "companyName", email, "primaryPocEmail", "primaryPocName", "contactPerson",
             "lsuName", city, status, "serviceStatus", "contractEndDate",
             "serviceStartDate", "joinDate"
      FROM "Customer"
      WHERE COALESCE(status, 'Active') ILIKE 'active'
        AND COALESCE("isGroup", false) = false
        AND "contractEndDate" IS NOT NULL
      ORDER BY id ASC
    `) as CustomerRenewalSource[]

    const upcoming = []
    const pending = []

    for (const c of customers) {
      const row = buildRenewalRow(c, asOf)
      if (!row) continue
      const flagged = ["RENEWAL_DUE", "RENEWAL_PENDING", "SERVICE_PAUSED", "PAUSED_PAYMENT"].includes(
        normalizeServiceStatus(c.serviceStatus),
      )
      if (row.isOverdue || flagged) {
        pending.push(row)
      } else if (row.daysLeft >= 0 && row.daysLeft <= 60) {
        upcoming.push(row)
      }
    }

    upcoming.sort((a, b) => a.daysLeft - b.daysLeft)
    pending.sort((a, b) => a.daysLeft - b.daysLeft)

    return NextResponse.json({
      success: true,
      upcoming,
      pending,
      counts: { upcoming: upcoming.length, pending: pending.length },
    })
  } catch (error) {
    console.error("Error fetching renewals:", error)
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest) {
  try {
    const auth = await requireRenewalsAdmin(request)
    if (!auth.ok) return auth.response

    await ensureCols()
    const body = await request.json()
    const ids = Array.isArray(body?.customerIds)
      ? body.customerIds.map((x: unknown) => String(x)).filter(Boolean)
      : []
    const bucket = String(body?.bucket || "upcoming")

    if (!ids.length && bucket === "selected") {
      return NextResponse.json({ success: false, error: "Select at least one customer" }, { status: 400 })
    }

    const asOf = new Date()
    const customers = (ids.length
      ? await sql.query(
          `SELECT id, email, "primaryPocEmail", "primaryPocEmailEnabled", "primaryPocStatus",
                  "collectionPocs", "companyName", "contactPerson", "primaryPocName",
                  "contractEndDate", "serviceStartDate", "joinDate", status, "serviceStatus"
           FROM "Customer"
           WHERE id = ANY($1::text[])
             AND COALESCE("isGroup", false) = false
             AND "contractEndDate" IS NOT NULL`,
          [ids],
        )
      : await sql`
          SELECT id, email, "primaryPocEmail", "primaryPocEmailEnabled", "primaryPocStatus",
                 "collectionPocs", "companyName", "contactPerson", "primaryPocName",
                 "contractEndDate", "serviceStartDate", "joinDate", status, "serviceStatus"
          FROM "Customer"
          WHERE COALESCE(status, 'Active') ILIKE 'active'
            AND COALESCE("isGroup", false) = false
            AND "contractEndDate" IS NOT NULL
        `) as CustomerRenewalSource[]

    const targets = []
    for (const c of customers) {
      const row = buildRenewalRow(c, asOf)
      if (!row) continue
      const flagged = ["RENEWAL_DUE", "RENEWAL_PENDING", "SERVICE_PAUSED", "PAUSED_PAYMENT"].includes(
        normalizeServiceStatus(c.serviceStatus),
      )
      if (ids.length) {
        targets.push({ ...c, renewal: row })
        continue
      }
      if (bucket === "pending" && (row.isOverdue || flagged)) {
        targets.push({ ...c, renewal: row })
      } else if (bucket !== "pending" && row.daysLeft >= 0 && row.daysLeft <= 60 && !flagged) {
        targets.push({ ...c, renewal: row })
      }
    }

    let sent = 0
    let failed = 0
    const errors: { id: string; error: string }[] = []

    for (const row of targets) {
      const { to, cc } = resolveRenewalRecipients(row)
      if (!to.includes("@")) {
        failed++
        errors.push({ id: row.id, error: "No email" })
        continue
      }
      try {
        await sendNotificationEmail({
          templateId: "service_renewal",
          to,
          cc,
          vars: {
            name:
              (row.primaryPocName || row.contactPerson || "").split(" ")[0] ||
              row.companyName ||
              "Partner",
            company: row.companyName,
            renewalDate: formatPortalDate(row.renewal.contractEndDate),
            daysLeft: String(Math.max(0, row.renewal.daysLeft)),
            customerId: row.id,
          },
        })
        if (row.renewal.daysLeft <= 30) {
          await sql`
            UPDATE "Customer"
            SET "serviceStatus" = ${deriveServiceStatusFromContractEnd(row.renewal.contractEndDate)},
                "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${row.id}
              AND COALESCE("serviceStatus", 'ACTIVE') NOT IN ('SERVICE_PAUSED', 'PAUSED_PAYMENT', 'INACTIVE')
          `
        }
        sent++
      } catch (err) {
        failed++
        errors.push({
          id: row.id,
          error: err instanceof Error ? err.message : "Send failed",
        })
      }
    }

    return NextResponse.json({
      success: true,
      sent,
      failed,
      total: targets.length,
      errors: errors.slice(0, 20),
      message: `Renewal emails queued for ${sent} of ${targets.length} client(s).`,
    })
  } catch (error) {
    console.error("Error sending renewal emails:", error)
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}

export const POST = withAudit("renewals", handlePOST)
