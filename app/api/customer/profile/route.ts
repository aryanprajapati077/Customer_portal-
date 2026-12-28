import { type NextRequest, NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireCustomerSession } from "@/lib/customer-api-auth"
import { getGroupLocations, sumKrCreditsForReadableScope } from "@/lib/group-customer-access"
import { ensureKrCreditsLockColumns } from "@/lib/kr-credits-lock"

/** Safe portal profile fields — never select password or secrets. */
const PROFILE_SELECT = `
  id, email, "companyName", "tradeName", city, state, gstin, "logoUrl",
  "lsuName", "lsuTechnicianName", "operationsIncharge",
  "contactPerson", "primaryPocName", "primaryPocEmail", "primaryPocNumber", "primaryPocDesignation",
  phone, address, status, "serviceStatus", "serviceStartDate", "contractEndDate",
  "collectionFrequency", "collectionPocs",
  "noOfKiosk", "noOfBasicKiosk", "noOfAdvanceKiosk", "noOfPanVendorKiosk", "noOfWallMountKiosk",
  "totalWasteCollected", "cigaretteButtsCollected", "microplasticsUpcycled",
  "waterResourcesProtected", "pendingCollection", "certificatesEarned",
  "co2Saved", "kraftrebornCredits",
  COALESCE("krCreditsLocked", false) AS "krCreditsLocked",
  "treesEquivalent", "monthlyTarget",
  "disposalUnitInstalled", "joinDate", industry, "employeeCount",
  "isGroup", "parentCustomerId", "updatedAt"
`

export async function GET(request: NextRequest) {
  try {
    // Always use the signed-in session — ignore stale customerId in query/localStorage.
    const session = await requireCustomerSession()
    if (!session.ok) return session.response
    const customerId = session.customerId
    const locationId = request.nextUrl.searchParams.get("locationId")

    await ensureKrCreditsLockColumns()
    const result = await sql.query(
      `SELECT ${PROFILE_SELECT} FROM "Customer" WHERE id = $1 LIMIT 1`,
      [customerId],
    )

    const customer = result?.[0]
    if (!customer) {
      return NextResponse.json({ success: false, error: "Customer not found" }, { status: 404 })
    }

    const customerData = customer as Record<string, unknown>
    const isGroup = Boolean(customerData.isGroup)
    const groupLocations = isGroup ? await getGroupLocations(customerId) : []

    // Prefer primary POC name for greeting when contactPerson is missing/title-only
    const contactPerson =
      String(customerData.contactPerson || customerData.primaryPocName || "").trim() || null

    const kraftrebornCredits = await sumKrCreditsForReadableScope(customerId, locationId)

    return NextResponse.json(
      {
        success: true,
        customer: {
          ...customerData,
          contactPerson,
          primaryPocName: customerData.primaryPocName ?? contactPerson,
          disposalUnitInstalled: customerData.disposalUnitInstalled ?? 0,
          totalWasteCollected: customerData.totalWasteCollected || 0,
          kraftrebornCredits,
          isGroup,
          parentCustomerId: customerData.parentCustomerId ?? null,
          groupLocations,
        },
      },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      },
    )
  } catch (error) {
    console.error("Error fetching customer profile:", error)
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}

/** Client edits their own contact name and phone. Email is the login ID, so only admin changes it. */
export async function PATCH(request: NextRequest) {
  try {
    const session = await requireCustomerSession()
    if (!session.ok) return session.response

    const body = await request.json().catch(() => null)
    const name = String(body?.name ?? "").trim()
    const phone = String(body?.phone ?? "").trim()
    if (!name || name.length > 100) {
      return NextResponse.json({ success: false, error: "Enter a name (max 100 characters)" }, { status: 400 })
    }
    if (!/^[0-9+()\-\s,/]{7,40}$/.test(phone)) {
      return NextResponse.json({ success: false, error: "Enter a valid phone number" }, { status: 400 })
    }

    // Admin reads the primaryPoc* columns and the portal reads the others; keep both in step.
    const rows = await sql`
      UPDATE "Customer"
      SET "contactPerson" = ${name}, "primaryPocName" = ${name},
          phone = ${phone}, "primaryPocNumber" = ${phone},
          "updatedAt" = CURRENT_TIMESTAMP
      WHERE id = ${session.customerId}
      RETURNING id
    `
    if (!rows[0]) {
      return NextResponse.json({ success: false, error: "Customer not found" }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Error updating customer profile:", error)
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}
