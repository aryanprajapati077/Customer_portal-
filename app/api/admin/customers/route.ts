import { type NextRequest, NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { hashPassword } from "@/lib/password"
import {
  COLLECTION_FREQUENCY_OPTIONS,
  formatCustomerId,
  parseCustomerIdNumber,
} from "@/lib/india-locations"
import { generatePortalPassword } from "@/lib/welcome-email"
import { isCustomerIndustry } from "@/lib/customer-fields"
import { saveBase64Image } from "@/lib/upload"
import {
  defaultEmailEnabled,
  defaultPocStatus,
  normalizeCollectionPocs,
} from "@/lib/poc-config"
import { normalizeServiceStatus, resolveServiceStatusOnSave } from "@/lib/service-status"
import { syncServiceStatusesFromContractDates } from "@/lib/service-renewal-reminders"
import { withAudit } from "@/lib/audit-log"
import { KR_LOCK_DEFAULT_REASON } from "@/lib/kr-credits-lock"

async function ensureCustomerColumns() {
  // Run once per server process — avoid ALTER TABLE on every list request
  const g = globalThis as typeof globalThis & { __buffCustomerCols?: Promise<void> }
  if (!g.__buffCustomerCols) {
    g.__buffCustomerCols = sql
      .query(
        `
    ALTER TABLE "Customer"
      ADD COLUMN IF NOT EXISTS "tradeName" TEXT,
      ADD COLUMN IF NOT EXISTS "city" TEXT,
      ADD COLUMN IF NOT EXISTS "state" TEXT,
      ADD COLUMN IF NOT EXISTS "lsuName" TEXT,
      ADD COLUMN IF NOT EXISTS "lsuTechnicianName" TEXT,
      ADD COLUMN IF NOT EXISTS "operationsIncharge" TEXT,
      ADD COLUMN IF NOT EXISTS "primaryPocName" TEXT,
      ADD COLUMN IF NOT EXISTS "primaryPocEmail" TEXT,
      ADD COLUMN IF NOT EXISTS "primaryPocNumber" TEXT,
      ADD COLUMN IF NOT EXISTS "primaryPocDesignation" TEXT,
      ADD COLUMN IF NOT EXISTS "primaryPocEmailEnabled" BOOLEAN DEFAULT true,
      ADD COLUMN IF NOT EXISTS "primaryPocStatus" TEXT DEFAULT 'Active',
      ADD COLUMN IF NOT EXISTS "collectionPocs" TEXT,
      ADD COLUMN IF NOT EXISTS "serviceStartDate" TIMESTAMP(3),
      ADD COLUMN IF NOT EXISTS "noOfKiosk" INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "noOfBasicKiosk" INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "noOfAdvanceKiosk" INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "noOfPanVendorKiosk" INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "noOfWallMountKiosk" INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "collectionFrequency" TEXT,
      ADD COLUMN IF NOT EXISTS "gstin" TEXT,
      ADD COLUMN IF NOT EXISTS "logoUrl" TEXT,
      ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS "serviceStatus" TEXT DEFAULT 'ACTIVE',
      ADD COLUMN IF NOT EXISTS "contractEndDate" TIMESTAMP(3),
      ADD COLUMN IF NOT EXISTS "welcomeEmailSentAt" TIMESTAMP(3),
      ADD COLUMN IF NOT EXISTS "kraftrebornCredits" DOUBLE PRECISION DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "krCreditsLocked" BOOLEAN NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "krCreditsLockedAt" TIMESTAMP(3),
      ADD COLUMN IF NOT EXISTS "krCreditsLockedReason" TEXT,
      ADD COLUMN IF NOT EXISTS "serviceAmount" DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS "serviceAmountNote" TEXT
  `,
      )
      .then(() =>
        sql.query(`
          UPDATE "Customer"
          SET "contractEndDate" = COALESCE("serviceStartDate", "joinDate") + INTERVAL '1 year',
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "contractEndDate" IS NULL
            AND COALESCE("serviceStartDate", "joinDate") IS NOT NULL
            AND COALESCE("isGroup", false) = false
        `),
      )
      .then(() => undefined)
      .catch((err) => {
        g.__buffCustomerCols = undefined
        throw err
      })
  }
  await g.__buffCustomerCols
}

async function nextCustomerId(): Promise<string> {
  const rows = await sql`
    SELECT id FROM "Customer" WHERE id ~ '^BI[0-9]+$'
  `
  let max = 0
  for (const row of rows as { id: string }[]) {
    const n = parseCustomerIdNumber(row.id)
    if (n != null && n > max) max = n
  }
  return formatCustomerId(max + 1)
}

function parseOptionalIsoDate(raw: unknown): string | null {
  if (raw == null || raw === "") return null
  const s = String(raw).trim()
  // Date-only inputs are calendar days in India — store as UTC midnight of that day.
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00:00.000Z`
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) {
    throw new Error("Invalid date")
  }
  return d.toISOString()
}

/** Same person can be login/POC for multiple locations — allow shared emails. */
async function ensureSharedLoginEmailsAllowed() {
  try {
    await sql.query(`ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_email_key"`)
    await sql.query(`DROP INDEX IF EXISTS "Customer_email_key"`)
  } catch {
    /* ignore */
  }
}

export async function GET(request: NextRequest) {
  try {
    const nextIdOnly = request.nextUrl.searchParams.get("nextId") === "1"
    const fields = request.nextUrl.searchParams.get("fields") || ""
    const take = Math.min(1000, Math.max(1, Number(request.nextUrl.searchParams.get("take") || "500")))
    const offset = Math.max(0, Number(request.nextUrl.searchParams.get("offset") || "0"))
    const q = String(request.nextUrl.searchParams.get("q") || "").trim()

    // Slim dropdown payload — skip full DDL and heavy columns
    if (fields === "options") {
      await ensureCustomerColumns()
      const pattern = q ? `%${q}%` : null
      const rows = pattern
        ? await sql`
            SELECT id, email, "companyName", "tradeName", status, "kraftrebornCredits",
                   COALESCE("isGroup", false) AS "isGroup",
                   COALESCE("krCreditsLocked", false) AS "krCreditsLocked",
                   "krCreditsLockedAt", "krCreditsLockedReason"
            FROM "Customer"
            WHERE id ILIKE ${pattern}
               OR email ILIKE ${pattern}
               OR "companyName" ILIKE ${pattern}
               OR "tradeName" ILIKE ${pattern}
            ORDER BY "companyName" ASC NULLS LAST, id ASC
            LIMIT ${take}
          `
        : await sql`
            SELECT id, email, "companyName", "tradeName", status, "kraftrebornCredits",
                   COALESCE("isGroup", false) AS "isGroup",
                   COALESCE("krCreditsLocked", false) AS "krCreditsLocked",
                   "krCreditsLockedAt", "krCreditsLockedReason"
            FROM "Customer"
            ORDER BY "companyName" ASC NULLS LAST, id ASC
            LIMIT ${take}
          `
      return NextResponse.json({ success: true, customers: rows })
    }

    await ensureCustomerColumns()

    if (nextIdOnly) {
      const id = await nextCustomerId()
      return NextResponse.json({ success: true, nextId: id })
    }

    // Re-align service statuses from renewal dates (throttled to once per few minutes).
    try {
      const g = globalThis as typeof globalThis & { __buffStatusSyncAt?: number }
      const now = Date.now()
      if (!g.__buffStatusSyncAt || now - g.__buffStatusSyncAt > 3 * 60_000) {
        g.__buffStatusSyncAt = now
        await syncServiceStatusesFromContractDates()
      }
    } catch (syncErr) {
      console.warn("service status sync on customers GET failed:", syncErr)
    }

    const statusFilter = String(request.nextUrl.searchParams.get("status") || "").trim()
    const welcomePending =
      request.nextUrl.searchParams.get("welcomePending") === "1" ||
      request.nextUrl.searchParams.get("welcomePending") === "true"

    const pattern = q ? `%${q}%` : null
    const clauses: string[] = []
    const values: unknown[] = []
    let i = 1

    if (pattern) {
      clauses.push(
        `(id ILIKE $${i} OR email ILIKE $${i} OR "companyName" ILIKE $${i} OR "tradeName" ILIKE $${i} OR gstin ILIKE $${i} OR city ILIKE $${i} OR state ILIKE $${i})`,
      )
      values.push(pattern)
      i++
    }
    if (statusFilter.toLowerCase() === "active") {
      clauses.push(`LOWER(COALESCE(status, '')) = 'active'`)
    } else if (statusFilter.toLowerCase() === "inactive") {
      clauses.push(`LOWER(COALESCE(status, '')) <> 'active'`)
    }
    if (welcomePending) {
      clauses.push(`"welcomeEmailSentAt" IS NULL`)
      clauses.push(`COALESCE("isGroup", false) = false`)
    }

    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""
    const query = `
      SELECT id, email, "companyName", "tradeName", industry, city, state, gstin, "logoUrl",
             latitude, longitude,
             "lsuName", "lsuTechnicianName", "operationsIncharge",
             "contactPerson", phone, address, status,
             "primaryPocName", "primaryPocEmail", "primaryPocNumber", "primaryPocDesignation",
             "primaryPocEmailEnabled", "primaryPocStatus",
             "collectionPocs", "collectionFrequency",
             "noOfKiosk", "noOfBasicKiosk", "noOfAdvanceKiosk", "noOfPanVendorKiosk", "noOfWallMountKiosk",
             "serviceStartDate",
             "serviceStatus", "contractEndDate",
             "totalWasteCollected", "disposalUnitInstalled", "monthlyTarget",
             "kraftrebornCredits", "updatedAt", "createdAt",
             "isGroup", "parentCustomerId", "welcomeEmailSentAt",
             "serviceAmount", "serviceAmountNote"
      FROM "Customer"
      ${where}
      ORDER BY id ASC
      LIMIT $${i} OFFSET $${i + 1}
    `
    values.push(take, offset)
    const rows = await sql.query(query, values)
    return NextResponse.json({ success: true, customers: rows })
  } catch (error) {
    console.error("Error fetching customers:", error)
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest) {
  try {
    await ensureCustomerColumns()
    const body = await request.json()

    const brandName = String(body.brandName || body.companyName || "").trim()
    const tradeName = String(body.tradeName || "").trim()
    const industry = String(body.industry || "").trim()
    const city = String(body.city || "").trim()
    const state = String(body.state || "").trim()
    const lsuName = String(body.lsuName || "").trim()
    const lsuTechnicianName = String(body.lsuTechnicianName || "").trim()
    const operationsIncharge = String(body.operationsIncharge || "").trim()
    const primaryPocName = String(body.primaryPocName || "").trim()
    const primaryPocEmail = String(body.primaryPocEmail || "").trim().toLowerCase()
    const primaryPocNumber = String(body.primaryPocNumber || "").trim()
    const primaryPocDesignation = String(body.primaryPocDesignation || "").trim()
    const collectionFrequency = String(body.collectionFrequency || "").trim()
    const serviceStartDateRaw = String(body.serviceStartDate || "").trim()
    const gstin = String(body.gstin || "").trim().toUpperCase()
    const collectionPocs = normalizeCollectionPocs(body.collectionPocs)

    const num = (v: unknown, def = 0) =>
      v != null && Number.isFinite(Number(v)) ? Number(v) : def
    const int = (v: unknown, def = 0) => Math.floor(num(v, def))
    const optionalCoord = (v: unknown): number | null => {
      if (v == null || v === "") return null
      const n = Number(v)
      return Number.isFinite(n) ? n : null
    }
    const latitude = optionalCoord(body.latitude)
    const longitude = optionalCoord(body.longitude)

    const noOfKiosk = int(body.noOfKiosk)
    const noOfBasicKiosk = int(body.noOfBasicKiosk)
    const noOfAdvanceKiosk = int(body.noOfAdvanceKiosk)
    const noOfPanVendorKiosk = int(body.noOfPanVendorKiosk)
    const noOfWallMountKiosk = int(body.noOfWallMountKiosk)
    const kraftrebornCredits =
      body.kraftrebornCredits !== "" && body.kraftrebornCredits != null
        ? Math.max(0, Math.floor(num(body.kraftrebornCredits)))
        : NaN

    const missing: string[] = []
    if (!brandName) missing.push("Customer Brand Name")
    if (!tradeName) missing.push("Customer Trade Name")
    if (!city) missing.push("City")
    if (!state) missing.push("State")
    if (!lsuName) missing.push("LSU Name")
    if (!lsuTechnicianName) missing.push("LSU Technician Name")
    if (!operationsIncharge) missing.push("Operations Incharge")
    if (!primaryPocName) missing.push("Primary POC name")
    if (!primaryPocEmail) missing.push("Primary POC Email")
    if (!primaryPocNumber) missing.push("Primary POC Number")
    if (!serviceStartDateRaw) missing.push("Service Start Date")
    if (!collectionFrequency) missing.push("Collection Frequency")
    if (body.noOfKiosk === "" || body.noOfKiosk == null || noOfKiosk < 0) {
      missing.push("No. Of Kiosk")
    }
    if (
      body.kraftrebornCredits === "" ||
      body.kraftrebornCredits == null ||
      !Number.isFinite(kraftrebornCredits) ||
      kraftrebornCredits < 0
    ) {
      missing.push("KR Amount")
    }
    if (!collectionPocs.length) {
      missing.push("Collection POC details")
    } else if (collectionPocs.some((p) => !p.name || !p.email || !p.number)) {
      missing.push("Collection POC name, email, and number (all rows)")
    }

    if (missing.length) {
      return NextResponse.json(
        { success: false, error: `Required: ${missing.join(", ")}` },
        { status: 400 },
      )
    }

    if (
      !COLLECTION_FREQUENCY_OPTIONS.includes(
        collectionFrequency as (typeof COLLECTION_FREQUENCY_OPTIONS)[number],
      )
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid collection frequency" },
        { status: 400 },
      )
    }

    if (industry && !isCustomerIndustry(industry)) {
      return NextResponse.json({ success: false, error: "Invalid industry" }, { status: 400 })
    }

    const serviceStartDate = new Date(serviceStartDateRaw)
    if (Number.isNaN(serviceStartDate.getTime())) {
      return NextResponse.json(
        { success: false, error: "Invalid service start date" },
        { status: 400 },
      )
    }

    const contractRenewalRaw = String(
      body.contractRenewalDate || body.contractEndDate || "",
    ).trim()
    const contractEndDate = contractRenewalRaw
      ? new Date(contractRenewalRaw)
      : new Date(serviceStartDate)
    if (!contractRenewalRaw) {
      contractEndDate.setUTCFullYear(contractEndDate.getUTCFullYear() + 1)
    }
    if (Number.isNaN(contractEndDate.getTime())) {
      return NextResponse.json(
        { success: false, error: "Invalid contract renewal date" },
        { status: 400 },
      )
    }

    const serviceStatus = resolveServiceStatusOnSave({
      contractEndDate,
      requestedServiceStatus: body.serviceStatus,
    })

    const emailLower = primaryPocEmail
    // Shared login emails are allowed (same person across locations).
    await ensureSharedLoginEmailsAllowed()

    const requestedId = String(body.customerId || body.id || "")
      .trim()
      .toUpperCase()
    let id = await nextCustomerId()
    if (requestedId) {
      if (!/^BI\d+$/.test(requestedId)) {
        return NextResponse.json(
          { success: false, error: "Customer ID must look like BI431" },
          { status: 400 },
        )
      }
      const taken = await sql`SELECT id FROM "Customer" WHERE id = ${requestedId} LIMIT 1`
      if (Array.isArray(taken) && taken.length > 0) {
        return NextResponse.json(
          { success: false, error: `Customer ID ${requestedId} already exists` },
          { status: 400 },
        )
      }
      id = requestedId
    }
    const tempPassword = generatePortalPassword(10)
    const passwordHash = await hashPassword(tempPassword)
    const now = new Date().toISOString()
    const address = [city, state].filter(Boolean).join(", ")
    const collectionPocsJson = JSON.stringify(collectionPocs)

    let logoUrl: string | null = null
    if (body.logoBase64 && String(body.logoBase64).startsWith("data:")) {
      try {
        const saved = await saveBase64Image(String(body.logoBase64), "logos", `customer-${id}`)
        logoUrl = saved.url
      } catch (logoErr) {
        console.error("Logo upload failed, continuing without file path:", logoErr)
        // Still store data URL so create succeeds; img src accepts data:
        logoUrl = String(body.logoBase64)
      }
    } else if (body.logoUrl) {
      logoUrl = String(body.logoUrl).trim() || null
    }

    const rows = await sql`
      INSERT INTO "Customer" (
        id, email, password, "companyName", "tradeName", industry, city, state, gstin, "logoUrl",
        latitude, longitude,
        "lsuName", "lsuTechnicianName", "operationsIncharge",
        "primaryPocName", "primaryPocEmail", "primaryPocNumber", "primaryPocDesignation",
        "collectionPocs", "serviceStartDate", "contractEndDate",
        "noOfKiosk", "noOfBasicKiosk", "noOfAdvanceKiosk", "noOfPanVendorKiosk", "noOfWallMountKiosk",
        "collectionFrequency", "kraftrebornCredits",
        "krCreditsLocked", "krCreditsLockedAt", "krCreditsLockedReason",
        "contactPerson", phone, address, status, "serviceStatus", "disposalUnitInstalled",
        "joinDate", "isGroup", "parentCustomerId",
        "createdAt", "updatedAt"
      ) VALUES (
        ${id},
        ${emailLower},
        ${passwordHash},
        ${brandName},
        ${tradeName},
        ${industry || null},
        ${city},
        ${state},
        ${gstin || null},
        ${logoUrl},
        ${latitude},
        ${longitude},
        ${lsuName},
        ${lsuTechnicianName},
        ${operationsIncharge},
        ${primaryPocName},
        ${primaryPocEmail},
        ${primaryPocNumber},
        ${primaryPocDesignation || null},
        ${collectionPocsJson},
        ${serviceStartDate.toISOString()},
        ${contractEndDate.toISOString()},
        ${noOfKiosk},
        ${noOfBasicKiosk},
        ${noOfAdvanceKiosk},
        ${noOfPanVendorKiosk},
        ${noOfWallMountKiosk},
        ${collectionFrequency},
        ${kraftrebornCredits},
        ${kraftrebornCredits > 0},
        ${kraftrebornCredits > 0 ? now : null},
        ${kraftrebornCredits > 0 ? KR_LOCK_DEFAULT_REASON : null},
        ${primaryPocName},
        ${primaryPocNumber},
        ${address},
        ${"Active"},
        ${serviceStatus},
        ${noOfKiosk},
        ${serviceStartDate.toISOString()},
        ${false},
        ${null},
        ${now},
        ${now}
      )
      RETURNING id, email, "companyName", "tradeName", industry, city, state, gstin, "logoUrl",
                latitude, longitude,
                "primaryPocName", "primaryPocEmail", "primaryPocNumber",
                "collectionFrequency", "noOfKiosk", "kraftrebornCredits", "serviceStartDate", "contractEndDate",
                "contactPerson", phone, address, status,
                "disposalUnitInstalled", "createdAt", "updatedAt"
    `

    const customerData =
      Array.isArray(rows) && rows.length > 0
        ? rows[0]
        : {
            id,
            email: emailLower,
            companyName: brandName,
            tradeName,
            city,
            state,
          }

    // Welcome email is NOT sent on create — admin sends in bulk after entering all clients.
    return NextResponse.json({
      success: true,
      customer: customerData,
      welcomeEmailSent: false,
      welcomeEmailDeferred: true,
    })
  } catch (error: unknown) {
    console.error("Error creating customer:", error)
    const errMsg = error instanceof Error ? error.message : "Server error"
    return NextResponse.json({ success: false, error: errMsg }, { status: 500 })
  }
}

async function handlePATCH(request: NextRequest) {
  try {
    await ensureCustomerColumns()
    const body = await request.json()
    const id = String(body?.id || "")
    if (!id) return NextResponse.json({ success: false, error: "Customer id required" }, { status: 400 })

    const hasAbsCredits = body?.kraftrebornCredits !== undefined
    const hasDeltaCredits = body?.kraftrebornCreditsDelta !== undefined
    if (hasAbsCredits && hasDeltaCredits) {
      return NextResponse.json(
        { success: false, error: "Provide either kraftrebornCredits or kraftrebornCreditsDelta" },
        { status: 400 },
      )
    }
    let creditsDelta: number | null = null

    const updates: string[] = []
    const values: unknown[] = []
    let i = 1

    if (body?.disposalUnitInstalled !== undefined) {
      const v = Number(body.disposalUnitInstalled)
      updates.push(`"disposalUnitInstalled" = $${i++}`)
      values.push(Number.isFinite(v) ? v : 0)
    }
    if (body?.monthlyTarget !== undefined) {
      const v = Number(body.monthlyTarget)
      updates.push(`"monthlyTarget" = $${i++}`)
      values.push(Number.isFinite(v) ? v : 0)
    }
    if (hasAbsCredits) {
      const v = Math.max(0, Math.floor(Number(body.kraftrebornCredits)))
      updates.push(`"kraftrebornCredits" = $${i++}`)
      values.push(Number.isFinite(v) ? v : 0)
    }
    if (hasDeltaCredits) {
      const v = Number(body.kraftrebornCreditsDelta)
      if (!Number.isFinite(v)) {
        return NextResponse.json({ success: false, error: "Invalid kraftrebornCreditsDelta" }, { status: 400 })
      }
      const delta = Math.floor(v)
      creditsDelta = delta
      updates.push(`"kraftrebornCredits" = GREATEST(0, COALESCE("kraftrebornCredits", 0) + $${i++})`)
      values.push(delta)
    }
    // Newly added credits start locked — admin unlocks them once payment is cleared.
    // Compared inside the UPDATE so re-saving an unchanged or lower balance never locks.
    if ((hasAbsCredits || hasDeltaCredits) && body?.krCreditsLocked === undefined) {
      const increased = hasDeltaCredits
        ? `$${i++}::float8 > 0`
        : `$${i++}::float8 > COALESCE("kraftrebornCredits", 0)`
      const abs = Math.max(0, Math.floor(Number(body.kraftrebornCredits)))
      values.push(hasDeltaCredits ? creditsDelta : Number.isFinite(abs) ? abs : 0)
      updates.push(`"krCreditsLocked" = CASE WHEN ${increased} THEN true ELSE "krCreditsLocked" END`)
      updates.push(
        `"krCreditsLockedAt" = CASE WHEN ${increased} THEN COALESCE("krCreditsLockedAt", CURRENT_TIMESTAMP) ELSE "krCreditsLockedAt" END`,
      )
      updates.push(
        `"krCreditsLockedReason" = CASE WHEN ${increased} THEN COALESCE("krCreditsLockedReason", '${KR_LOCK_DEFAULT_REASON}') ELSE "krCreditsLockedReason" END`,
      )
    }
    if (body?.krCreditsLocked !== undefined) {
      const locked = Boolean(body.krCreditsLocked)
      updates.push(`"krCreditsLocked" = $${i++}`)
      values.push(locked)
      updates.push(`"krCreditsLockedAt" = $${i++}`)
      values.push(locked ? new Date().toISOString() : null)
      if (body?.krCreditsLockedReason !== undefined || locked) {
        updates.push(`"krCreditsLockedReason" = $${i++}`)
        values.push(
          locked
            ? String(body.krCreditsLockedReason || "Service payment pending").trim() || "Service payment pending"
            : null,
        )
      } else if (!locked) {
        updates.push(`"krCreditsLockedReason" = $${i++}`)
        values.push(null)
      }
    }
    if (body?.status !== undefined) {
      updates.push(`status = $${i++}`)
      values.push(String(body.status))
    }

    const hasContractDateUpdate =
      body?.contractEndDate !== undefined || body?.contractRenewalDate !== undefined

    if (hasContractDateUpdate) {
      const iso = parseOptionalIsoDate(body.contractEndDate ?? body.contractRenewalDate)
      updates.push(`"contractEndDate" = $${i++}`)
      values.push(iso)
      // Date wins for ACTIVE / RENEWAL_DUE / RENEWAL_PENDING; paused/payment/inactive holds stay manual.
      const resolved = resolveServiceStatusOnSave({
        contractEndDate: iso,
        requestedServiceStatus: body?.serviceStatus,
      })
      updates.push(`"serviceStatus" = $${i++}`)
      values.push(resolved)
    } else if (body?.serviceStatus !== undefined) {
      updates.push(`"serviceStatus" = $${i++}`)
      values.push(normalizeServiceStatus(body.serviceStatus))
    }
    if (body?.clearLogo === true) {
      updates.push(`"logoUrl" = $${i++}`)
      values.push(null)
    } else if (body?.logoBase64 !== undefined && body?.logoBase64 !== null && body?.logoBase64 !== "") {
      let logoUrl: string | null = null
      if (String(body.logoBase64).startsWith("data:")) {
        try {
          const saved = await saveBase64Image(String(body.logoBase64), "logos", `customer-${id}`)
          logoUrl = saved.url
        } catch (logoErr) {
          console.error("Logo upload failed:", logoErr)
          logoUrl = String(body.logoBase64)
        }
      } else if (body?.logoUrl !== undefined) {
        logoUrl = String(body.logoUrl || "").trim() || null
      }
      updates.push(`"logoUrl" = $${i++}`)
      values.push(logoUrl)
    } else if (body?.logoUrl !== undefined) {
      updates.push(`"logoUrl" = $${i++}`)
      values.push(String(body.logoUrl || "").trim() || null)
    }
    if (body?.isGroup !== undefined) {
      updates.push(`"isGroup" = $${i++}`)
      values.push(Boolean(body.isGroup))
    }
    if (body?.parentCustomerId !== undefined) {
      updates.push(`"parentCustomerId" = $${i++}`)
      values.push(body.parentCustomerId ? String(body.parentCustomerId) : null)
    }
    if (body?.email !== undefined && body?.primaryPocEmail === undefined) {
      const email = String(body.email).toLowerCase().trim()
      if (!email.includes("@")) {
        return NextResponse.json({ success: false, error: "Valid email required" }, { status: 400 })
      }
      await ensureSharedLoginEmailsAllowed()
      updates.push(`email = $${i++}`)
      values.push(email)
    }
    if (body?.primaryPocEmail !== undefined) {
      const email = String(body.primaryPocEmail).toLowerCase().trim()
      if (!email.includes("@")) {
        return NextResponse.json({ success: false, error: "Valid primary POC email required" }, { status: 400 })
      }
      updates.push(`"primaryPocEmail" = $${i++}`)
      values.push(email)
      // Primary POC is the portal login identity — always keep login email in sync.
      await ensureSharedLoginEmailsAllowed()
      updates.push(`email = $${i++}`)
      values.push(email)
    }

    const setText = (col: string, raw: unknown) => {
      updates.push(`"${col}" = $${i++}`)
      values.push(raw == null || raw === "" ? null : String(raw).trim())
    }
    if (body?.companyName !== undefined || body?.brandName !== undefined) {
      const name = String(body.companyName ?? body.brandName ?? "").trim()
      if (!name) return NextResponse.json({ success: false, error: "Brand name required" }, { status: 400 })
      updates.push(`"companyName" = $${i++}`)
      values.push(name)
    }
    if (body?.tradeName !== undefined) setText("tradeName", body.tradeName)
    if (body?.industry !== undefined) {
      const industry = String(body.industry || "").trim()
      if (industry && !isCustomerIndustry(industry)) {
        return NextResponse.json({ success: false, error: "Invalid industry" }, { status: 400 })
      }
      setText("industry", industry)
    }
    if (body?.serviceAmount !== undefined) {
      // Price shown on the Customer Profile; blank clears it.
      const raw = body.serviceAmount
      let amount: number | null = null
      if (raw !== null && String(raw).trim() !== "") {
        amount = Number(String(raw).replace(/[,₹\s]/g, ""))
        if (!Number.isFinite(amount) || amount < 0) {
          return NextResponse.json({ success: false, error: "Price must be a positive number" }, { status: 400 })
        }
      }
      updates.push(`"serviceAmount" = $${i++}`)
      values.push(amount)
    }
    if (body?.serviceAmountNote !== undefined) {
      updates.push(`"serviceAmountNote" = $${i++}`)
      values.push(String(body.serviceAmountNote ?? "").trim().slice(0, 300) || null)
    }
    if (body?.gstin !== undefined) {
      updates.push(`gstin = $${i++}`)
      values.push(String(body.gstin || "").trim().toUpperCase() || null)
    }
    if (body?.city !== undefined) setText("city", body.city)
    if (body?.state !== undefined) setText("state", body.state)
    if (body?.city !== undefined || body?.state !== undefined) {
      // Reports print the location from address; keep it in step with city/state
      // (it is set to "City, State" on create and was never updated on edit).
      const part = (raw: unknown, col: string) => {
        if (raw === undefined) return `NULLIF(TRIM(${col}), '')`
        values.push(raw == null ? null : String(raw).trim() || null)
        return `$${i++}::text`
      }
      const cityExpr = part(body.city, "city")
      const stateExpr = part(body.state, "state")
      updates.push(`address = COALESCE(NULLIF(CONCAT_WS(', ', ${cityExpr}, ${stateExpr}), ''), address)`)
    }
    if (body?.latitude !== undefined) {
      const raw = body.latitude
      const n = raw == null || raw === "" ? null : Number(raw)
      if (n != null && !Number.isFinite(n)) {
        return NextResponse.json({ success: false, error: "Invalid latitude" }, { status: 400 })
      }
      updates.push(`latitude = $${i++}`)
      values.push(n)
    }
    if (body?.longitude !== undefined) {
      const raw = body.longitude
      const n = raw == null || raw === "" ? null : Number(raw)
      if (n != null && !Number.isFinite(n)) {
        return NextResponse.json({ success: false, error: "Invalid longitude" }, { status: 400 })
      }
      updates.push(`longitude = $${i++}`)
      values.push(n)
    }
    if (body?.lsuName !== undefined) setText("lsuName", body.lsuName)
    if (body?.lsuTechnicianName !== undefined) setText("lsuTechnicianName", body.lsuTechnicianName)
    if (body?.operationsIncharge !== undefined) setText("operationsIncharge", body.operationsIncharge)
    if (body?.primaryPocName !== undefined) {
      setText("primaryPocName", body.primaryPocName)
      updates.push(`"contactPerson" = $${i++}`)
      values.push(String(body.primaryPocName || "").trim() || null)
    }
    if (body?.primaryPocNumber !== undefined) {
      setText("primaryPocNumber", body.primaryPocNumber)
      updates.push(`phone = $${i++}`)
      values.push(String(body.primaryPocNumber || "").trim() || null)
    }
    if (body?.primaryPocDesignation !== undefined) setText("primaryPocDesignation", body.primaryPocDesignation)
    if (body?.primaryPocEmailEnabled !== undefined) {
      updates.push(`"primaryPocEmailEnabled" = $${i++}`)
      values.push(defaultEmailEnabled(body.primaryPocEmailEnabled))
    }
    if (body?.primaryPocStatus !== undefined) {
      updates.push(`"primaryPocStatus" = $${i++}`)
      values.push(defaultPocStatus(String(body.primaryPocStatus)))
    }
    if (body?.collectionPocs !== undefined) {
      const pocs = normalizeCollectionPocs(body.collectionPocs)
      updates.push(`"collectionPocs" = $${i++}`)
      values.push(pocs.length ? JSON.stringify(pocs) : null)
    }
    if (body?.collectionFrequency !== undefined) setText("collectionFrequency", body.collectionFrequency)
    if (body?.serviceStartDate !== undefined) {
      updates.push(`"serviceStartDate" = $${i++}`)
      values.push(parseOptionalIsoDate(body.serviceStartDate))
    }
    if (body?.noOfKiosk !== undefined) {
      const v = Math.max(0, Math.floor(Number(body.noOfKiosk) || 0))
      updates.push(`"noOfKiosk" = $${i++}`)
      values.push(v)
      updates.push(`"disposalUnitInstalled" = $${i++}`)
      values.push(v)
    }
    for (const col of [
      "noOfBasicKiosk",
      "noOfAdvanceKiosk",
      "noOfPanVendorKiosk",
      "noOfWallMountKiosk",
    ] as const) {
      if (body?.[col] !== undefined) {
        updates.push(`"${col}" = $${i++}`)
        values.push(Math.max(0, Math.floor(Number(body[col]) || 0)))
      }
    }

    if (updates.length === 0) {
      return NextResponse.json({ success: false, error: "No fields to update" }, { status: 400 })
    }

    updates.push(`"updatedAt" = CURRENT_TIMESTAMP`)

    const query = `
      UPDATE "Customer"
      SET ${updates.join(", ")}
      WHERE id = $${i}
      RETURNING id, email, "companyName", "tradeName", city, state, gstin, "logoUrl",
                latitude, longitude,
                "contactPerson", phone, address, status,
                "primaryPocEmail",
                "totalWasteCollected", "disposalUnitInstalled", "monthlyTarget",
                "kraftrebornCredits", "krCreditsLocked", "krCreditsLockedAt", "krCreditsLockedReason",
                "updatedAt",
                "isGroup", "parentCustomerId"
    `
    values.push(id)

    const beforeRows = hasAbsCredits || hasDeltaCredits
      ? await sql`SELECT "kraftrebornCredits", email, "primaryPocEmail", "companyName", "contactPerson" FROM "Customer" WHERE id = ${id} LIMIT 1`
      : []

    const rows = await sql.query(query, values)

    if ((hasAbsCredits || hasDeltaCredits) && beforeRows[0]) {
      const before = beforeRows[0] as {
        kraftrebornCredits?: number
        email?: string
        primaryPocEmail?: string | null
        companyName?: string
        contactPerson?: string | null
      }
      const prev = Number(before.kraftrebornCredits) || 0
      const next = hasDeltaCredits
        ? Math.max(0, prev + (creditsDelta ?? 0))
        : Math.max(0, Math.floor(Number(body.kraftrebornCredits)))
      const added = next - prev
      if (Number.isFinite(added) && added > 0) {
        const to = String(before.primaryPocEmail || before.email || "")
          .toLowerCase()
          .trim()
        if (to.includes("@")) {
          try {
            const { sendNotificationEmail } = await import("@/lib/send-notification-email")
            await sendNotificationEmail({
              templateId: "kraftreborn_balance_added",
              to,
              vars: {
                name: before.contactPerson?.split(" ")[0] || before.companyName || "Partner",
                company: before.companyName || "",
                amount: String(Math.round(added)),
                balance: String(Math.round(next)),
                customerId: id,
              },
            })
          } catch (err) {
            console.error("Balance added email failed:", err)
          }
        }
      }
    }

    if (body?.resolveEmailIssue || body?.email || body?.primaryPocEmail) {
      const { resolveEmailDeliveryLogsForCustomer } = await import("@/lib/email-delivery-log")
      await resolveEmailDeliveryLogsForCustomer(id, body?.oldEmail ? String(body.oldEmail) : undefined)
      if (body?.emailLogId) {
        const { resolveEmailDeliveryLog } = await import("@/lib/email-delivery-log")
        await resolveEmailDeliveryLog(String(body.emailLogId))
      }
    }

    return NextResponse.json({ success: true, customer: rows?.[0] || null })
  } catch (error: unknown) {
    console.error("Error updating customer:", error)
    const pg = error as { code?: string; constraint?: string }
    if (pg.code === "23505" && String(pg.constraint || "").includes("email")) {
      await ensureSharedLoginEmailsAllowed()
      return NextResponse.json(
        { success: false, error: "Please save again — shared login emails are now allowed." },
        { status: 409 },
      )
    }
    if (error instanceof Error && error.message === "Invalid date") {
      return NextResponse.json({ success: false, error: "Invalid date" }, { status: 400 })
    }
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}

export const POST = withAudit("customers", handlePOST)
export const PATCH = withAudit("customers", handlePATCH)
