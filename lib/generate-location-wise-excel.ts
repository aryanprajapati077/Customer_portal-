import ExcelJS from "exceljs"
import { sql } from "@/lib/db"
import { getGroupLocations, isGroupCustomer } from "@/lib/group-customer-access"
import { resolveReportDateWindow } from "@/lib/report-date-range"

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

// Dates are stored as IST midnight (18:30 UTC the previous day); bucket in IST, not server time.
const IST_OFFSET_MS = 330 * 60 * 1000

function istParts(d: Date) {
  const s = new Date(d.getTime() + IST_OFFSET_MS)
  return { y: s.getUTCFullYear(), m: s.getUTCMonth(), d: s.getUTCDate() }
}

function monthIndex(d: Date) {
  const p = istParts(d)
  return p.y * 12 + p.m
}

function monthLabel(idx: number) {
  return `${MONTHS_SHORT[idx % 12]}-${String(Math.floor(idx / 12)).slice(2)}`
}

function formatInstallDate(d: Date) {
  const p = istParts(d)
  return `${String(p.d).padStart(2, "0")}-${String(p.m + 1).padStart(2, "0")}-${p.y}`
}

function round3(n: number) {
  return Math.round(n * 1000) / 1000
}

function locationLabel(name: string, city: string | null) {
  const c = (city || "").trim()
  if (!c || name.toLowerCase().includes(c.toLowerCase())) return name
  return `${name}, ${c}`
}

function safeFilePart(s: string) {
  return s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
}

const FILL_HEADER = "FFA4C2F4"
const FILL_MONTH = "FFD9D2E9"
const FILL_TOTAL = "FFD0E0E3"

function fill(cell: ExcelJS.Cell, argb: string) {
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } }
}

function border(cell: ExcelJS.Cell) {
  cell.border = {
    top: { style: "thin" },
    left: { style: "thin" },
    bottom: { style: "thin" },
    right: { style: "thin" },
  }
}

export class NotGroupClientError extends Error {
  constructor() {
    super("Location-wise collection report is only available for group clients")
  }
}

export type CollectionStatus = "Completed" | "No Collection" | "Pending" | "Installed"

export type LocationWiseRow = {
  id: string
  name: string
  installed: Date | null
  kiosks: { total: number; basic: number; advance: number; other: number }
  /** month index → { kg, status }; months before installation are absent */
  months: Map<number, { kg: number; status: CollectionStatus }>
  totalKg: number
  completedMonths: number
  noCollectionMonths: number
  pendingMonths: number
  lastCollection: Date | null
  serviceStatus: string | null
  contractEnd: Date | null
}

/**
 * Month × location data for a group client: kg collected and a status per month.
 * Status: Completed (kg > 0) · Pending (a pending/scheduled entry, or the current month not yet collected) ·
 * Installed (installation month, nothing collected yet) · No Collection (no entry, or only 0 kg).
 * Always runs from the group's first installation month; the selected range / period only decides the last month.
 */
export async function getLocationWiseData(
  groupId: string,
  options?: { period?: string; range?: string; startDate?: string; endDate?: string },
) {
  if (!(await isGroupCustomer(groupId))) throw new NotGroupClientError()

  const [groupRows, locations] = await Promise.all([
    sql`SELECT "companyName" FROM "Customer" WHERE id = ${groupId} LIMIT 1`,
    getGroupLocations(groupId),
  ])
  if (locations.length === 0) throw new Error("Group has no linked locations")
  const groupName = String((groupRows[0] as { companyName?: string } | undefined)?.companyName || groupId)

  const ids = locations.map((l) => l.id)
  const infoRows = (await sql.query(
    `SELECT id, COALESCE("serviceStartDate", "joinDate") AS installed, "noOfKiosk", "noOfBasicKiosk", "noOfAdvanceKiosk",
            "noOfPanVendorKiosk", "noOfWallMountKiosk", "serviceStatus", "contractEndDate"
       FROM "Customer" WHERE id = ANY($1::text[])`,
    [ids],
  )) as {
    id: string
    installed: string | Date | null
    noOfKiosk: number | null
    noOfBasicKiosk: number | null
    noOfAdvanceKiosk: number | null
    noOfPanVendorKiosk: number | null
    noOfWallMountKiosk: number | null
    serviceStatus: string | null
    contractEndDate: string | Date | null
  }[]
  const toDate = (v: string | Date | null) => {
    if (!v) return null
    const d = new Date(v)
    return Number.isNaN(d.getTime()) ? null : d
  }
  const info = new Map(infoRows.map((r) => [r.id, r]))
  const installed = new Map<string, Date>()
  for (const r of infoRows) {
    const d = toDate(r.installed)
    if (d) installed.set(r.id, d)
  }

  const window = resolveReportDateWindow({
    range: options?.range,
    period: options?.period,
    startDate: options?.startDate,
    endDate: options?.endDate,
  })
  const now = new Date()
  // The window's end is built in server-local time (UTC on the server), so "30 Nov 23:59 UTC" is
  // already 1 Dec in IST and would add an empty December. Re-anchor that calendar day to IST.
  const w = window.endDate
  const endIst = w
    ? new Date(Date.UTC(w.getFullYear(), w.getMonth(), w.getDate() + 1) - IST_OFFSET_MS - 1)
    : now
  const end = endIst < now ? endIst : now
  const lastMonth = monthIndex(end)
  const start = [...installed.values()].reduce<Date | null>((min, d) => (!min || d < min ? d : min), null)

  const values: unknown[] = [ids, end.toISOString()]
  let text = `SELECT "customerId", weight, date, status FROM "Collection" WHERE "customerId" = ANY($1::text[]) AND date <= $2`
  if (start) {
    text += ` AND date >= $3`
    values.push(start.toISOString())
  }
  const collections = (await sql.query(text, values)) as {
    customerId: string
    weight: number | string | null
    date: string | Date
    status: string | null
  }[]

  // per location per month: completed kg, whether a pending/scheduled entry exists
  const agg = new Map<string, Map<number, { kg: number; pending: boolean }>>()
  const last = new Map<string, Date>()
  let firstMonth = start ? monthIndex(start) : Number.POSITIVE_INFINITY
  for (const c of collections) {
    const d = new Date(c.date)
    if (Number.isNaN(d.getTime())) continue
    const mi = monthIndex(d)
    firstMonth = Math.min(firstMonth, mi)
    const byMonth = agg.get(c.customerId) ?? new Map<number, { kg: number; pending: boolean }>()
    const cell = byMonth.get(mi) ?? { kg: 0, pending: false }
    const completed = (c.status || "completed").toLowerCase() === "completed"
    const w = Number(c.weight) || 0
    if (completed) {
      cell.kg += w
      if (w > 0 && (!last.get(c.customerId) || d > last.get(c.customerId)!)) last.set(c.customerId, d)
    } else cell.pending = true
    byMonth.set(mi, cell)
    agg.set(c.customerId, byMonth)
  }
  const currentMonth = monthIndex(now)
  if (!Number.isFinite(firstMonth)) firstMonth = lastMonth
  const months: number[] = []
  for (let m = firstMonth; m <= lastMonth; m++) months.push(m)

  const rows: LocationWiseRow[] = locations.map((l) => {
    const r = info.get(l.id)
    const inst = installed.get(l.id) ?? null
    const instMonth = inst ? monthIndex(inst) : null
    const byMonth = new Map<number, { kg: number; status: CollectionStatus }>()
    let totalKg = 0
    let completedMonths = 0
    let noCollectionMonths = 0
    let pendingMonths = 0
    for (const mi of months) {
      const a = agg.get(l.id)?.get(mi)
      const kg = a?.kg ?? 0
      if (instMonth != null && mi < instMonth && kg === 0) continue
      let status: CollectionStatus
      if (kg > 0) status = "Completed"
      else if (a?.pending || mi === currentMonth) status = "Pending"
      else if (mi === instMonth) status = "Installed"
      else status = "No Collection"
      if (status === "Completed") completedMonths++
      if (status === "No Collection") noCollectionMonths++
      if (status === "Pending") pendingMonths++
      totalKg += kg
      byMonth.set(mi, { kg, status })
    }
    const basic = Number(r?.noOfBasicKiosk) || 0
    const advance = Number(r?.noOfAdvanceKiosk) || 0
    const other = (Number(r?.noOfPanVendorKiosk) || 0) + (Number(r?.noOfWallMountKiosk) || 0)
    const total = Math.max(Number(r?.noOfKiosk) || 0, basic + advance + other)
    return {
      id: l.id,
      name: locationLabel(l.companyName, l.city),
      installed: inst,
      kiosks: { total, basic, advance, other },
      months: byMonth,
      totalKg,
      completedMonths,
      noCollectionMonths,
      pendingMonths,
      lastCollection: last.get(l.id) ?? null,
      serviceStatus: r?.serviceStatus ?? null,
      contractEnd: toDate(r?.contractEndDate ?? null),
    }
  })

  return { groupName, months, rows, firstMonth, lastMonth }
}

export function kioskLabel(k: LocationWiseRow["kiosks"]) {
  const parts = [k.basic && `${k.basic} Basic`, k.advance && `${k.advance} Advance`, k.other && `${k.other} Other`].filter(Boolean)
  const typed = k.basic + k.advance + k.other
  return parts.length && typed === k.total ? `${k.total} (${parts.join(", ")})` : String(k.total)
}

export { monthLabel as locationWiseMonthLabel, formatInstallDate as locationWiseDate }

const STATUS_FILL: Record<Exclude<CollectionStatus, "Completed">, { fill: string; font: string }> = {
  "No Collection": { fill: "FFF8D7DA", font: "FFB42318" },
  Pending: { fill: "FFFFF1CC", font: "FF8A5A00" },
  Installed: { fill: "FFE8F0FE", font: "FF1A4F9C" },
}

/**
 * Month × location collection matrix (kg) for a group client, one column per location,
 * with kiosks installed, a status for every month and a per-location summary.
 */
export async function generateLocationWiseExcel(
  groupId: string,
  options?: { period?: string; range?: string; startDate?: string; endDate?: string },
) {
  const { groupName, months, rows, firstMonth, lastMonth } = await getLocationWiseData(groupId, options)

  const wb = new ExcelJS.Workbook()
  wb.creator = "Buffindia"
  const ws = wb.addWorksheet("Location-wise Collection", {
    views: [{ state: "frozen", xSplit: 1, ySplit: 3 }],
  })

  const n = rows.length
  const totalCol = n + 2
  ws.getColumn(1).width = 24
  for (let i = 0; i < n; i++) ws.getColumn(i + 2).width = 26
  ws.getColumn(totalCol).width = 16

  const center: Partial<ExcelJS.Alignment> = { horizontal: "center", vertical: "middle", wrapText: true }
  const styleRow = (row: ExcelJS.Row, bg: string, bold = true) => {
    for (let c = 1; c <= totalCol; c++) {
      const cell = row.getCell(c)
      cell.font = { bold, size: 11 }
      cell.alignment = center
      fill(cell, bg)
      border(cell)
    }
  }

  // Header: Campus | locations… | Total, then installation date and kiosks installed
  const header = ws.getRow(1)
  header.getCell(1).value = "Campus"
  rows.forEach((l, i) => (header.getCell(i + 2).value = l.name))
  header.getCell(totalCol).value = "Total"
  header.height = 36

  const instRow = ws.getRow(2)
  instRow.getCell(1).value = "Installation Date"
  rows.forEach((l, i) => (instRow.getCell(i + 2).value = l.installed ? formatInstallDate(l.installed) : "—"))

  const kioskRow = ws.getRow(3)
  kioskRow.getCell(1).value = "Kiosks Installed"
  rows.forEach((l, i) => (kioskRow.getCell(i + 2).value = kioskLabel(l.kiosks)))
  kioskRow.getCell(totalCol).value = rows.reduce((a, l) => a + l.kiosks.total, 0)
  for (const row of [header, instRow, kioskRow]) styleRow(row, FILL_HEADER)

  const FIRST = 4
  months.forEach((mi, r) => {
    const row = ws.getRow(FIRST + r)
    const label = row.getCell(1)
    label.value = monthLabel(mi)
    label.font = { bold: true, size: 11 }
    fill(label, FILL_MONTH)
    let rowTotal = 0
    rows.forEach((l, i) => {
      const cell = row.getCell(i + 2)
      const m = l.months.get(mi)
      if (!m) {
        cell.value = null
      } else if (m.status === "Completed") {
        cell.value = round3(m.kg)
      } else {
        const st = STATUS_FILL[m.status]
        cell.value = m.status
        fill(cell, st.fill)
        cell.font = { size: 10, color: { argb: st.font } }
      }
      rowTotal += m?.kg ?? 0
    })
    row.getCell(totalCol).value = round3(rowTotal)
    for (let c = 1; c <= totalCol; c++) {
      const cell = row.getCell(c)
      cell.alignment = { horizontal: "center", vertical: "middle" }
      border(cell)
    }
  })

  const grandTotal = rows.reduce((a, l) => a + l.totalKg, 0)
  let at = FIRST + months.length
  const totalRow = ws.getRow(at++)
  totalRow.getCell(1).value = "Total (kg)"
  rows.forEach((l, i) => (totalRow.getCell(i + 2).value = round3(l.totalKg)))
  totalRow.getCell(totalCol).value = round3(grandTotal)
  styleRow(totalRow, FILL_TOTAL)

  const summary: [string, (l: LocationWiseRow) => string | number, string | number][] = [
    ["Months Completed", (l) => l.completedMonths, rows.reduce((a, l) => a + l.completedMonths, 0)],
    ["Months No Collection", (l) => l.noCollectionMonths, rows.reduce((a, l) => a + l.noCollectionMonths, 0)],
    ["Last Collection", (l) => (l.lastCollection ? formatInstallDate(l.lastCollection) : "—"), ""],
  ]
  for (const [label, get, tot] of summary) {
    const row = ws.getRow(at++)
    row.getCell(1).value = label
    rows.forEach((l, i) => (row.getCell(i + 2).value = get(l)))
    row.getCell(totalCol).value = tot
    styleRow(row, FILL_TOTAL, false)
    row.getCell(1).font = { bold: true, size: 11 }
  }

  const grandRow = ws.getRow(at++)
  grandRow.getCell(1).value = "Grand Total (kg)"
  if (n > 1) ws.mergeCells(grandRow.number, 2, grandRow.number, n + 1)
  grandRow.getCell(2).value = round3(grandTotal)
  styleRow(grandRow, FILL_HEADER)

  const notes = [
    "Values in kg of cigarette waste collected (completed collections).",
    "No Collection = no collection that month, or 0 kg collected · Pending = scheduled / not yet collected · Installed = installation month.",
  ]
  notes.forEach((t, i) => {
    const note = ws.getRow(at + 1 + i).getCell(1)
    note.value = t
    note.font = { italic: true, size: 9, color: { argb: "FF6B6B6B" } }
  })

  ws.eachRow((row) => {
    row.eachCell((cell) => {
      cell.font = { name: "Arial", size: 11, ...cell.font }
    })
  })

  const buffer = Buffer.from(await wb.xlsx.writeBuffer())
  const filename = `${safeFilePart(groupName)}-Location-wise-Collection-${monthLabel(firstMonth)}-to-${monthLabel(lastMonth)}.xlsx`
  return { buffer, filename }
}
