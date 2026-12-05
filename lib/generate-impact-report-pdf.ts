import { resolveReportDateWindow } from "@/lib/report-date-range"
import { applyReportPeriodLabels } from "@/lib/report-period-labels"
import { sql } from "@/lib/db"
import { computeImpactReportData } from "@/lib/esg-metrics"
import { ImpactReportPdfDocument } from "@/lib/impact-report-pdf"
import { earliestServiceStartIso, fetchReportCollections, serviceStartIso } from "@/lib/report-collections"
import { resolveReportScope } from "@/lib/group-customer-access"
import React from "react"
import { renderToBuffer } from "@react-pdf/renderer"

export function parsePeriodMonth(period?: string | null): Date | undefined {
  if (!period?.trim()) return undefined
  const match = period.match(/^(\d{4})-(\d{2})$/)
  if (!match) return undefined
  const year = Number(match[1])
  const month = Number(match[2]) - 1
  if (!Number.isFinite(year) || !Number.isFinite(month)) return undefined
  return new Date(year, month + 1, 0, 23, 59, 59, 999)
}

export type ImpactReportOptions = {
  period?: string
  range?: string
  startDate?: string
  endDate?: string
  logoUrl?: string | null
  /** Aggregate collections across linked locations (group portal). */
  scopeCustomerIds?: string[]
}

export async function generateImpactReportPdf(
  customerId: string,
  options?: ImpactReportOptions,
) {
  const scopeIds = await resolveReportScope(customerId, options?.scopeCustomerIds)
  const isAggregate = scopeIds.length > 1

  const window = resolveReportDateWindow({
    range: options?.range,
    period: options?.period,
    startDate: options?.startDate,
    endDate: options?.endDate,
  })

  const endIso = window.endDate?.toISOString()

  const [customerRows, aggregateRows] = await Promise.all([
    sql`
      SELECT id, "companyName",
             -- city/state are what admins edit; address is only a fallback for old rows
             COALESCE(NULLIF(CONCAT_WS(', ', NULLIF(TRIM(city), ''), NULLIF(TRIM(state), '')), ''), address) AS address, "joinDate", "serviceStartDate", "disposalUnitInstalled",
             "totalWasteCollected", "kraftrebornCredits", "contactPerson", email, "logoUrl"
      FROM "Customer"
      WHERE id = ${customerId}
      LIMIT 1
    `,
    isAggregate
      ? sql`
          SELECT
            COALESCE(SUM("disposalUnitInstalled"), 0)::float AS "disposalUnitInstalled",
            COALESCE(SUM("totalWasteCollected"), 0)::float AS "totalWasteCollected",
            COALESCE(SUM("kraftrebornCredits"), 0)::float AS "kraftrebornCredits"
          FROM "Customer"
          WHERE id = ANY(${scopeIds}::text[])
        `
      : Promise.resolve([]),
  ])

  const customer = customerRows[0] as Record<string, unknown> | undefined
  if (!customer) {
    throw new Error("Customer not found")
  }

  const cumulativeStart = isAggregate
    ? await earliestServiceStartIso(scopeIds)
    : serviceStartIso(
        customer.serviceStartDate as string | Date | null,
        customer.joinDate as string | Date | null,
      )

  // Portal ranges (month / quarterly / this-year / custom) use the selected window.
  // Email sends { period } with no range — stay cumulative from service start.
  const useWindowStart =
    Boolean(options?.range) &&
    options?.range !== "installation" &&
    Boolean(window.startDate)
  const startIso = useWindowStart
    ? window.startDate!.toISOString()
    : cumulativeStart

  const collectionRows = await fetchReportCollections(scopeIds, {
    startIso,
    endIso,
  })

  const aggregate = aggregateRows[0] as
    | {
        disposalUnitInstalled?: number
        totalWasteCollected?: number
        kraftrebornCredits?: number
      }
    | undefined

  const reportData = computeImpactReportData(
    {
      id: String(customer.id),
      companyName: String(customer.companyName),
      address: customer.address as string | null,
      joinDate: (customer.serviceStartDate || customer.joinDate) as string | Date | null,
      disposalUnitInstalled: isAggregate
        ? Number(aggregate?.disposalUnitInstalled) || 0
        : Number(customer.disposalUnitInstalled) || 0,
      totalWasteCollected: isAggregate
        ? Number(aggregate?.totalWasteCollected) || 0
        : Number(customer.totalWasteCollected) || 0,
      kraftrebornCredits: isAggregate
        ? Number(aggregate?.kraftrebornCredits) || 0
        : Number(customer.kraftrebornCredits) || 0,
    },
    collectionRows as { weight?: number | string | null }[],
    window.endDate,
  )

  applyReportPeriodLabels(reportData, window, {
    period: options?.period,
    range: options?.range,
    useWindowStart,
    cumulativeStart,
  })
  const { loadLogoForPdf } = await import("@/lib/resolve-logo")
  const logo =
    (await loadLogoForPdf(options?.logoUrl)) ||
    (await loadLogoForPdf(customer.logoUrl as string | null))
  if (logo) {
    reportData.logoUrl = logo.dataUrl
    reportData.logoWidth = logo.width
    reportData.logoHeight = logo.height
  } else {
    reportData.logoUrl = null
    reportData.logoWidth = null
    reportData.logoHeight = null
  }

  const pdfBuffer = await renderToBuffer(
    React.createElement(ImpactReportPdfDocument, { data: reportData }) as any,
  )

  const filename = `${reportData.customerId}-ESG-Report-${reportData.reportingPeriod.replace(/\s+/g, "-").replace(/–/g, "-")}.pdf`

  return {
    pdfBuffer: Buffer.from(pdfBuffer),
    filename,
    reportData,
    customer: {
      id: String(customer.id),
      email: String(customer.email || ""),
      companyName: String(customer.companyName),
      contactPerson: customer.contactPerson as string | null,
    },
  }
}
