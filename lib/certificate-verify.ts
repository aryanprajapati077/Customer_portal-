import QRCode from "qrcode"
import { sql } from "@/lib/db"
import { absoluteUrl } from "@/lib/site-config"

/**
 * Public certificate verification.
 *
 * Every time a Clean Environmental Partnership certificate PDF is generated, the figures printed
 * on it are saved in "CertificateVerification" (keyed by certificate number). The QR code on the
 * certificate is static and points straight at /certificate/verify/<certificateNumber>, which
 * shows those certified figures plus the year-wise collection history of the client.
 */

export const BUTTS_PER_KG = 3000
export const MICROPLASTIC_RATIO = 0.8
export const RECYCLED_PERCENT = 80

const IST_MIN = 330
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** Certificate numbers look like BUFF-CEP-732-BI532-2026. */
export function normalizeCertificateNumber(raw: unknown): string | null {
  let s = String(raw ?? "")
  try {
    s = decodeURIComponent(s)
  } catch {
    /* already decoded */
  }
  s = s.trim().toUpperCase()
  return /^[A-Z0-9][A-Z0-9-]{2,79}$/.test(s) ? s : null
}

export function certificateVerifyPath(certificateNumber: string) {
  return `/certificate/verify/${encodeURIComponent(certificateNumber)}`
}

export function certificateVerifyUrl(certificateNumber: string) {
  return absoluteUrl(certificateVerifyPath(certificateNumber))
}

/** Static QR (direct URL, no redirect service) — PNG data URL for the PDF. */
export function certificateQrDataUrl(certificateNumber: string) {
  return QRCode.toDataURL(certificateVerifyUrl(certificateNumber), {
    errorCorrectionLevel: "M",
    margin: 0,
    width: 480,
    color: { dark: "#000000", light: "#FFFFFF" },
  })
}

/** Static QR as a downloadable PNG (with quiet zone). */
export function certificateQrPng(certificateNumber: string) {
  return QRCode.toBuffer(certificateVerifyUrl(certificateNumber), {
    type: "png",
    errorCorrectionLevel: "M",
    margin: 2,
    width: 1024,
    color: { dark: "#000000", light: "#FFFFFF" },
  })
}

/** "28 Sep 2026" in IST. */
export function formatCertDate(d: Date | string | null | undefined): string {
  if (!d) return ""
  const t = new Date(d)
  if (Number.isNaN(t.getTime())) return String(d)
  const ist = new Date(t.getTime() + IST_MIN * 60_000)
  return `${String(ist.getUTCDate()).padStart(2, "0")} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`
}

export async function ensureCertificateVerificationTable() {
  const g = globalThis as typeof globalThis & { __certVerifyTable?: Promise<void> }
  if (!g.__certVerifyTable) {
    g.__certVerifyTable = (async () => {
      await sql.query(
        `CREATE TABLE IF NOT EXISTS "CertificateVerification" (
          "certificateNumber" TEXT PRIMARY KEY,
          "certificateId" TEXT,
          "customerId" TEXT NOT NULL,
          "companyName" TEXT NOT NULL,
          "location" TEXT NOT NULL DEFAULT '',
          "totalWasteKg" DOUBLE PRECISION NOT NULL DEFAULT 0,
          "cigaretteButts" BIGINT NOT NULL DEFAULT 0,
          "microplasticKg" DOUBLE PRECISION NOT NULL DEFAULT 0,
          "recycledPercent" INTEGER NOT NULL DEFAULT 80,
          "issueDate" TIMESTAMP(3) NOT NULL,
          "validUntil" TIMESTAMP(3),
          "firstGeneratedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(),
          "lastGeneratedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(),
          "generatedCount" INTEGER NOT NULL DEFAULT 1
        )`,
      )
      await sql.query(
        `CREATE INDEX IF NOT EXISTS "CertificateVerification_customer_idx" ON "CertificateVerification" ("customerId")`,
      )
    })().catch((e) => {
      g.__certVerifyTable = undefined
      throw e
    })
  }
  return g.__certVerifyTable
}

export type CertificateSnapshot = {
  certificateNumber: string
  certificateId: string | null
  customerId: string
  companyName: string
  location: string
  totalWasteKg: number
  cigaretteButts: number
  microplasticKg: number
  recycledPercent: number
  issueDate: Date
  validUntil: Date | null
}

/** Saves the figures printed on a generated certificate so the QR page shows the same numbers. */
export async function recordCertificateSnapshot(s: CertificateSnapshot) {
  await ensureCertificateVerificationTable()
  await sql`
    INSERT INTO "CertificateVerification" (
      "certificateNumber", "certificateId", "customerId", "companyName", "location",
      "totalWasteKg", "cigaretteButts", "microplasticKg", "recycledPercent",
      "issueDate", "validUntil"
    ) VALUES (
      ${s.certificateNumber}, ${s.certificateId}, ${s.customerId}, ${s.companyName}, ${s.location},
      ${s.totalWasteKg}, ${Math.round(s.cigaretteButts)}, ${s.microplasticKg}, ${s.recycledPercent},
      ${s.issueDate}, ${s.validUntil}
    )
    ON CONFLICT ("certificateNumber") DO UPDATE SET
      "certificateId" = EXCLUDED."certificateId",
      "customerId" = EXCLUDED."customerId",
      "companyName" = EXCLUDED."companyName",
      "location" = EXCLUDED."location",
      "totalWasteKg" = EXCLUDED."totalWasteKg",
      "cigaretteButts" = EXCLUDED."cigaretteButts",
      "microplasticKg" = EXCLUDED."microplasticKg",
      "recycledPercent" = EXCLUDED."recycledPercent",
      "issueDate" = EXCLUDED."issueDate",
      "validUntil" = EXCLUDED."validUntil",
      "lastGeneratedAt" = NOW(),
      "generatedCount" = "CertificateVerification"."generatedCount" + 1
  `
}

export type YearImpact = {
  year: number
  wasteKg: number
  butts: number
  collections: number
  months: number[] // kg per month, Jan..Dec (IST)
}

export type CertificateVerification = {
  certificateNumber: string
  companyName: string
  location: string
  customerId: string
  issueDate: string // "28 Sep 2026"
  validUntil: string // "28 Sep 2027" or ""
  status: "valid" | "expired"
  certifiedAsOf: string
  certified: { wasteKg: number; butts: number; microplasticKg: number; recycledPercent: number }
  certificateYear: number
  partnerSince: string
  totalCollections: number
  years: YearImpact[]
}

function parseDate(v: unknown): Date | null {
  if (v == null || v === "") return null
  const s = String(v).trim()
  if (/^lifetime$/i.test(s)) return null
  const d = v instanceof Date ? v : new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Valid through the end of the validUntil day (IST). */
function isValid(validUntil: Date | null, now = new Date()) {
  if (!validUntil) return false
  const ist = new Date(validUntil.getTime() + IST_MIN * 60_000)
  const endIstMs = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 23, 59, 59, 999)
  return now.getTime() <= endIstMs - IST_MIN * 60_000
}

function istYear(d: Date) {
  return new Date(d.getTime() + IST_MIN * 60_000).getUTCFullYear()
}

export async function getCertificateVerification(rawNumber: string): Promise<CertificateVerification | null> {
  const number = normalizeCertificateNumber(rawNumber)
  if (!number) return null
  await ensureCertificateVerificationTable()

  type Base = {
    customerId: string
    companyName: string
    location: string
    totalWasteKg: number
    butts: number
    microplasticKg: number
    recycledPercent: number
    issueDate: Date
    validUntil: Date | null
    asOf: Date
  }
  let base: Base | null = null

  const snap = (
    await sql`SELECT * FROM "CertificateVerification" WHERE UPPER("certificateNumber") = ${number} LIMIT 1`
  )[0] as Record<string, unknown> | undefined

  if (snap) {
    base = {
      customerId: String(snap.customerId),
      companyName: String(snap.companyName),
      location: String(snap.location || ""),
      totalWasteKg: Number(snap.totalWasteKg) || 0,
      butts: Number(snap.cigaretteButts) || 0,
      microplasticKg: Number(snap.microplasticKg) || 0,
      recycledPercent: Number(snap.recycledPercent) || RECYCLED_PERCENT,
      issueDate: parseDate(snap.issueDate) || new Date(),
      validUntil: parseDate(snap.validUntil),
      asOf: parseDate(snap.lastGeneratedAt) || new Date(),
    }
  } else {
    // Certificates issued before verification existed: fall back to the live certificate record.
    const cert = (
      await sql`
        SELECT c."customerId", c."issueDate", c."validUntil",
               cu."companyName", cu."tradeName", cu.city, cu.state, cu.address, cu."totalWasteCollected",
               (SELECT COALESCE(SUM(weight), 0)::float FROM "Collection" WHERE "customerId" = c."customerId") AS total
        FROM "Certificate" c
        JOIN "Customer" cu ON cu.id = c."customerId"
        WHERE UPPER(c."certificateNumber") = ${number} AND LOWER(COALESCE(c.type, '')) = 'services'
        LIMIT 1
      `
    )[0] as Record<string, unknown> | undefined
    if (!cert) return null
    const total = Number(cert.total) > 0 ? Number(cert.total) : Number(cert.totalWasteCollected) || 0
    const loc = [cert.city, cert.state].filter(Boolean).join(", ") || String(cert.address || "").split(",").slice(-2).join(",").trim()
    base = {
      customerId: String(cert.customerId),
      companyName: String(cert.companyName || cert.tradeName || "Partner Organization").trim(),
      location: loc || "India",
      totalWasteKg: total,
      butts: Math.round(total * BUTTS_PER_KG),
      microplasticKg: +(total * MICROPLASTIC_RATIO).toFixed(2),
      recycledPercent: RECYCLED_PERCENT,
      issueDate: parseDate(cert.issueDate) || new Date(),
      validUntil: parseDate(cert.validUntil),
      asOf: new Date(),
    }
  }

  const [rows, firstRows] = await Promise.all([
    sql`
      SELECT EXTRACT(YEAR FROM ("date" + INTERVAL '330 minutes'))::int AS y,
             EXTRACT(MONTH FROM ("date" + INTERVAL '330 minutes'))::int AS m,
             COALESCE(SUM(weight), 0)::float AS kg,
             COUNT(*) FILTER (WHERE weight > 0)::int AS n
      FROM "Collection"
      WHERE "customerId" = ${base.customerId}
      GROUP BY 1, 2
      ORDER BY 1, 2
    `,
    sql`
      SELECT LEAST(
        (SELECT MIN("date") FROM "Collection" WHERE "customerId" = ${base.customerId} AND weight > 0),
        (SELECT "joinDate" FROM "Customer" WHERE id = ${base.customerId})
      ) AS since
    `,
  ])

  const byYear = new Map<number, YearImpact>()
  for (const r of rows as { y: number; m: number; kg: number; n: number }[]) {
    const y = Number(r.y)
    if (!byYear.has(y)) byYear.set(y, { year: y, wasteKg: 0, butts: 0, collections: 0, months: Array(12).fill(0) })
    const yi = byYear.get(y)!
    const kg = Number(r.kg) || 0
    yi.months[Number(r.m) - 1] += kg
    yi.wasteKg += kg
    yi.collections += Number(r.n) || 0
  }
  const years = [...byYear.values()]
    .filter((y) => y.wasteKg > 0 || y.collections > 0)
    .map((y) => ({
      ...y,
      wasteKg: +y.wasteKg.toFixed(2),
      butts: Math.round(y.wasteKg * BUTTS_PER_KG),
      months: y.months.map((v) => +v.toFixed(2)),
    }))
    .sort((a, b) => a.year - b.year)

  const since = parseDate((firstRows[0] as { since?: unknown } | undefined)?.since)

  return {
    certificateNumber: number,
    companyName: base.companyName,
    location: base.location,
    customerId: base.customerId.toUpperCase(),
    issueDate: formatCertDate(base.issueDate),
    validUntil: base.validUntil ? formatCertDate(base.validUntil) : "",
    status: isValid(base.validUntil) ? "valid" : "expired",
    certifiedAsOf: formatCertDate(base.asOf),
    certified: {
      wasteKg: base.totalWasteKg,
      butts: base.butts,
      microplasticKg: base.microplasticKg,
      recycledPercent: base.recycledPercent,
    },
    certificateYear: istYear(base.issueDate),
    partnerSince: since ? formatCertDate(since) : "",
    totalCollections: years.reduce((s, y) => s + y.collections, 0),
    years,
  }
}
