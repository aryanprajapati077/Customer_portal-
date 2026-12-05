import "server-only"
import { sql } from "@/lib/db"
import { ensureGroupColumns, resolveReportScopeCustomerIds } from "@/lib/group-customer-access"
import { ensureKrCreditsLockColumns } from "@/lib/kr-credits-lock"
import { parseCollectionPocForms } from "@/lib/poc-config"
import { ensureVaultTables } from "@/lib/vault"

/** Sales-facing service amount (contract value), editable from the customer profile page. */
export async function ensureServiceAmountColumns() {
  const g = globalThis as typeof globalThis & { __buffServiceAmountCols?: Promise<void> }
  if (!g.__buffServiceAmountCols) {
    g.__buffServiceAmountCols = sql
      .query(
        `ALTER TABLE "Customer"
           ADD COLUMN IF NOT EXISTS "serviceAmount" DOUBLE PRECISION,
           ADD COLUMN IF NOT EXISTS "serviceAmountNote" TEXT`,
      )
      .then(() => undefined)
      .catch((e) => {
        g.__buffServiceAmountCols = undefined
        throw e
      })
  }
  await g.__buffServiceAmountCols
}

const CLAIM_DONE = new Set(["completed", "shipped"])
const CLAIM_PENDING = new Set(["pending", "processing"])

type Row = Record<string, unknown>
const num = (v: unknown) => Number(v) || 0
const str = (v: unknown) => (v == null || v === "" ? null : String(v))

export async function getCustomerProfile(customerId: string, options: { includeVault: boolean }) {
  await Promise.all([ensureGroupColumns(), ensureKrCreditsLockColumns(), ensureServiceAmountColumns()])

  const rows = await sql.query<Row>(`SELECT * FROM "Customer" WHERE id = $1 LIMIT 1`, [customerId])
  const c = rows[0]
  if (!c) return null

  const scopeIds = await resolveReportScopeCustomerIds(customerId)
  const isGroup = Boolean(c.isGroup)
  const parentId = str(c.parentCustomerId)
  const city = str(c.city)
  const gstin = str(c.gstin)

  const [
    collectionStats,
    lastCollections,
    orders,
    certificates,
    reports,
    sameCity,
    groupLocations,
    parentRows,
    quotations,
    vaultFiles,
  ] = await Promise.all([
    sql.query<Row>(
      `SELECT
         COALESCE(SUM(weight) FILTER (WHERE LOWER(COALESCE(status,'completed')) = 'completed'), 0) AS "totalKg",
         COUNT(*) FILTER (WHERE LOWER(COALESCE(status,'completed')) = 'completed' AND weight > 0) AS "completedCount",
         COUNT(*) FILTER (WHERE LOWER(COALESCE(status,'completed')) <> 'completed') AS "pendingCount",
         MAX(date) FILTER (WHERE LOWER(COALESCE(status,'completed')) = 'completed' AND weight > 0) AS "lastDate",
         COALESCE(SUM(weight) FILTER (
           WHERE LOWER(COALESCE(status,'completed')) = 'completed' AND date >= NOW() - INTERVAL '90 days'), 0) AS "last90Kg"
       FROM "Collection" WHERE "customerId" = ANY($1::text[])`,
      [scopeIds],
    ),
    sql.query<Row>(
      `SELECT col.id, col."customerId", col.date, col.weight, col.status, col.location, col."collectorName", col.notes,
              cu."companyName"
         FROM "Collection" col JOIN "Customer" cu ON cu.id = col."customerId"
        WHERE col."customerId" = ANY($1::text[])
        ORDER BY col.date DESC LIMIT 5`,
      [scopeIds],
    ),
    sql.query<Row>(
      `SELECT o.id, o."orderNumber", o.status, o.subtotal, o."useKrCredits", o."creditsDeducted", o."createdAt",
              o."completedAt",
              COALESCE((SELECT json_agg(json_build_object('name', i."productName", 'qty', i.quantity))
                          FROM "OrderItem" i WHERE i."orderId" = o.id), '[]'::json) AS items
         FROM "ShopOrder" o WHERE o."customerId" = $1 ORDER BY o."createdAt" DESC`,
      [customerId],
    ),
    sql.query<Row>(
      `SELECT id, name, "certificateNumber", "issueDate", type, "driveFileUrl", "validUntil"
         FROM "Certificate" WHERE "customerId" = $1 ORDER BY "issueDate" DESC LIMIT 50`,
      [customerId],
    ),
    sql.query<Row>(
      `SELECT id, name, date, type, "driveFileUrl", period FROM "Report"
        WHERE "customerId" = $1 ORDER BY date DESC LIMIT 50`,
      [customerId],
    ),
    city
      ? sql.query<Row>(
          `SELECT cu.id, cu."companyName", cu."tradeName", cu.address, cu.status, cu."serviceStatus",
                  COALESCE(cu."serviceStartDate", cu."joinDate") AS installed,
                  COALESCE(cu."noOfKiosk", 0) AS kiosks, cu."primaryPocName", cu."primaryPocNumber",
                  COALESCE((SELECT SUM(weight) FROM "Collection" col
                             WHERE col."customerId" = cu.id AND LOWER(COALESCE(col.status,'completed')) = 'completed'), 0) AS "totalKg"
             FROM "Customer" cu
            WHERE LOWER(TRIM(cu.city)) = LOWER(TRIM($1)) AND cu.id <> $2 AND COALESCE(cu."isGroup", false) = false
            ORDER BY cu."companyName" ASC LIMIT 200`,
          [city, customerId],
        )
      : Promise.resolve([] as Row[]),
    isGroup || parentId
      ? sql.query<Row>(
          `SELECT id, "companyName", city, state, COALESCE("noOfKiosk", 0) AS kiosks, "serviceStatus",
                  COALESCE("serviceStartDate", "joinDate") AS installed
             FROM "Customer" WHERE "parentCustomerId" = $1 ORDER BY "companyName" ASC`,
          [isGroup ? customerId : parentId],
        )
      : Promise.resolve([] as Row[]),
    parentId
      ? sql.query<Row>(`SELECT id, "companyName" FROM "Customer" WHERE id = $1 LIMIT 1`, [parentId])
      : Promise.resolve([] as Row[]),
    gstin
      ? sql
          .query<Row>(
            `SELECT id, "piNo", "kioskType", "grandTotal", status, "createdAt" FROM "Quotation"
              WHERE UPPER("gstin") = UPPER($1) ORDER BY "createdAt" DESC LIMIT 10`,
            [gstin],
          )
          .catch(() => [] as Row[]) // table only exists once a quotation was made
      : Promise.resolve([] as Row[]),
    options.includeVault
      ? ensureVaultTables().then(() =>
          sql.query<Row>(
            `SELECT id, fy, folder, name, size, "contentType", "createdAt", "uploadedBy" FROM "VaultFile"
              WHERE "customerId" = $1 ORDER BY fy DESC, folder ASC, "createdAt" DESC`,
            [customerId],
          ),
        )
      : Promise.resolve(null),
  ])

  const stats = collectionStats[0] ?? {}
  const basic = num(c.noOfBasicKiosk)
  const advance = num(c.noOfAdvanceKiosk)
  const panVendor = num(c.noOfPanVendorKiosk)
  const wallMount = num(c.noOfWallMountKiosk)
  // A group's own kiosk count is usually 0; its locations hold the kiosks.
  const locationKiosks = isGroup ? groupLocations.reduce((a, l) => a + num(l.kiosks), 0) : 0
  const totalKiosks = Math.max(num(c.noOfKiosk), basic + advance + panVendor + wallMount, locationKiosks)

  const claims = orders.map((o) => ({
    id: String(o.id),
    orderNumber: String(o.orderNumber),
    status: String(o.status),
    amount: num(o.subtotal),
    usesCredits: Boolean(o.useKrCredits),
    createdAt: o.createdAt as string,
    completedAt: (o.completedAt as string | null) ?? null,
    items: (Array.isArray(o.items) ? o.items : []) as { name: string; qty: number }[],
  }))
  const sumBy = (set: Set<string>) =>
    claims.filter((o) => set.has(o.status.toLowerCase())).reduce((a, o) => a + o.amount, 0)

  const pocs = [
    c.primaryPocName || c.primaryPocEmail || c.primaryPocNumber
      ? {
          name: str(c.primaryPocName),
          email: str(c.primaryPocEmail),
          number: str(c.primaryPocNumber),
          designation: str(c.primaryPocDesignation),
          role: "Primary",
          status: str(c.primaryPocStatus) ?? "Active",
        }
      : null,
    ...parseCollectionPocForms(str(c.collectionPocs))
      .filter((p) => p.name || p.email || p.number)
      .map((p) => ({
      name: p.name || null,
      email: p.email || null,
      number: p.number || null,
      designation: p.designation || null,
      role: "Collection",
      status: p.status,
    })),
  ].filter(Boolean)

  return {
    customer: {
      id: String(c.id),
      companyName: String(c.companyName),
      tradeName: str(c.tradeName),
      email: str(c.email),
      phone: str(c.phone),
      contactPerson: str(c.contactPerson),
      address: str(c.address),
      city,
      state: str(c.state),
      gstin,
      industry: str(c.industry),
      logoUrl: str(c.logoUrl),
      status: str(c.status),
      serviceStatus: str(c.serviceStatus),
      serviceStartDate: str(c.serviceStartDate) ?? str(c.joinDate),
      contractEndDate: str(c.contractEndDate),
      collectionFrequency: str(c.collectionFrequency),
      lsuName: str(c.lsuName),
      lsuTechnicianName: str(c.lsuTechnicianName),
      operationsIncharge: str(c.operationsIncharge),
      latitude: c.latitude == null ? null : num(c.latitude),
      longitude: c.longitude == null ? null : num(c.longitude),
      notes: str(c.notes),
      isGroup,
      parent: parentRows[0] ? { id: String(parentRows[0].id), companyName: String(parentRows[0].companyName) } : null,
      serviceAmount: c.serviceAmount == null ? null : num(c.serviceAmount),
      serviceAmountNote: str(c.serviceAmountNote),
    },
    kiosks: { total: totalKiosks, basic, advance, panVendor, wallMount },
    collections: {
      totalKg: num(stats.totalKg),
      last90Kg: num(stats.last90Kg),
      completedCount: num(stats.completedCount),
      pendingCount: num(stats.pendingCount),
      lastDate: (stats.lastDate as string | null) ?? null,
      last5: lastCollections.map((r) => ({
        id: String(r.id),
        date: r.date as string,
        weight: num(r.weight),
        status: str(r.status) ?? "Completed",
        location: str(r.location),
        collectorName: str(r.collectorName),
        notes: str(r.notes),
        companyName: str(r.companyName),
        customerId: String(r.customerId),
      })),
    },
    kraftreborn: {
      balance: num(c.kraftrebornCredits),
      locked: Boolean(c.krCreditsLocked),
      lockedReason: str(c.krCreditsLockedReason),
      claimedAmount: sumBy(CLAIM_DONE),
      pendingAmount: sumBy(CLAIM_PENDING),
      claimsDone: claims.filter((o) => CLAIM_DONE.has(o.status.toLowerCase())).length,
      claimsPending: claims.filter((o) => CLAIM_PENDING.has(o.status.toLowerCase())).length,
      claims,
    },
    pocs,
    sameCity: sameCity.map((r) => ({
      id: String(r.id),
      companyName: String(r.companyName),
      tradeName: str(r.tradeName),
      address: str(r.address),
      status: str(r.status),
      serviceStatus: str(r.serviceStatus),
      installed: (r.installed as string | null) ?? null,
      kiosks: num(r.kiosks),
      totalKg: num(r.totalKg),
      poc: str(r.primaryPocName),
      pocNumber: str(r.primaryPocNumber),
    })),
    groupLocations: groupLocations.map((r) => ({
      id: String(r.id),
      companyName: String(r.companyName),
      city: str(r.city),
      state: str(r.state),
      kiosks: num(r.kiosks),
      serviceStatus: str(r.serviceStatus),
      installed: (r.installed as string | null) ?? null,
    })),
    quotations: quotations.map((q) => ({
      id: String(q.id),
      piNo: String(q.piNo),
      kioskType: str(q.kioskType),
      grandTotal: num(q.grandTotal),
      status: str(q.status),
      createdAt: q.createdAt as string,
    })),
    documents: {
      certificates: certificates.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        number: str(r.certificateNumber),
        date: r.issueDate as string,
        type: str(r.type),
        url: str(r.driveFileUrl),
        validUntil: str(r.validUntil),
      })),
      reports: reports.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        date: r.date as string,
        type: str(r.type),
        url: str(r.driveFileUrl),
        period: str(r.period),
      })),
      vault: vaultFiles
        ? vaultFiles.map((f) => ({
            id: String(f.id),
            fy: String(f.fy ?? ""),
            folder: String(f.folder),
            name: String(f.name),
            size: num(f.size),
            contentType: String(f.contentType),
            createdAt: f.createdAt as string,
            uploadedBy: str(f.uploadedBy),
          }))
        : null,
    },
    generatedAt: new Date().toISOString(),
  }
}

export type CustomerProfile = NonNullable<Awaited<ReturnType<typeof getCustomerProfile>>>
