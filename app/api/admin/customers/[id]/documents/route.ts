import { type NextRequest, NextResponse } from "next/server"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { hasAdminPermission } from "@/lib/admin-permissions"
import { sql } from "@/lib/db"
import { prisma } from "@/lib/prisma"
import { generateImpactReportPdf } from "@/lib/generate-impact-report-pdf"
import { generateImpactReportExcel } from "@/lib/generate-impact-report-excel"
import { generateLocationWiseExcel, NotGroupClientError } from "@/lib/generate-location-wise-excel"
import { generateServiceCertificatePdf } from "@/lib/generate-service-certificate-pdf"
import { generateKraftRebornCertificatePdf } from "@/lib/generate-kraftreborn-certificate-pdf"
import { parsePeriodToMonthKey } from "@/lib/report-periods"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Reports and certificates for the Customer Profile page. Gated on the "customers" permission
 * (the profile's own audience, e.g. sales) rather than "reports" / "certificates", and every
 * document is checked to belong to the customer in the URL.
 *
 *   ?kind=report&reportId=…&format=pdf|excel|location   a stored monthly report
 *   ?kind=report&period=YYYY-MM&format=…                any month (installation → month end)
 *   ?kind=certificate&certificateId=…                    a certificate
 * PDFs open inline in the tab; add download=1 to save instead. Errors render as a small page,
 * since these URLs are opened directly in a browser tab.
 */

function errorPage(message: string, status: number) {
  const safe = message.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!)
  return new NextResponse(
    `<!doctype html><meta charset="utf-8"><title>Document unavailable</title>
<body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;color:#1d1d1f">
<div style="text-align:center;max-width:460px"><h1 style="font-size:20px">Document unavailable</h1>
<p style="color:#6e6e73;font-size:14px">${safe}</p>
<p><a href="javascript:window.close()" style="color:#1B7339;font-size:14px">Close tab</a></p></div></body>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  )
}

function fileResponse(buffer: Buffer | Uint8Array, filename: string, contentType: string, inline: boolean) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
    },
  })
}

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

function monthKeyFromDate(date: unknown): string | null {
  const d = new Date(String(date))
  if (Number.isNaN(d.getTime())) return null
  // Report dates are stored as IST month end; read the month in IST.
  const ist = new Date(d.getTime() + 330 * 60 * 1000)
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}`
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdminSession(request)
  if (!session) return errorPage("Your admin session has expired — sign in again.", 401)
  if (!hasAdminPermission(session.role, session.permissions, "customers")) {
    return errorPage("You do not have access to customer documents.", 403)
  }

  const { id: customerId } = await params
  const sp = request.nextUrl.searchParams
  const kind = sp.get("kind")
  const download = sp.get("download") === "1"

  try {
    if (kind === "certificate") {
      const certificateId = sp.get("certificateId") || ""
      const cert = await prisma.certificate.findUnique({ where: { id: certificateId } })
      if (!cert || cert.customerId !== customerId) return errorPage("Certificate not found for this customer.", 404)

      if (cert.type === "KraftReborn") {
        const order = await prisma.shopOrder.findFirst({
          where: { orderNumber: cert.certificateNumber, customerId },
          include: { items: true },
        })
        if (!order) return errorPage("The Kraftreborn order behind this certificate was not found.", 404)
        const { pdfBuffer, filename } = await generateKraftRebornCertificatePdf({
          contactName: "Partner",
          orderId: order.orderNumber,
          orderAmountRupees: order.subtotal,
          productCount: order.items.reduce((s, i) => s + i.quantity, 0),
        })
        return fileResponse(pdfBuffer, filename, "application/pdf", !download)
      }

      const { pdfBuffer, filename } = await generateServiceCertificatePdf(customerId, cert.id)
      return fileResponse(pdfBuffer, filename, "application/pdf", !download)
    }

    if (kind === "report") {
      const format = sp.get("format") || "pdf"
      if (format !== "pdf" && format !== "excel" && format !== "location") {
        return errorPage("Unknown report format.", 400)
      }

      let period = sp.get("period")?.trim() || ""
      const reportId = sp.get("reportId")
      if (reportId) {
        const rows = await sql`SELECT "customerId", period, date FROM "Report" WHERE id = ${reportId} LIMIT 1`
        const report = rows[0] as { customerId: string; period: string | null; date: string | Date | null } | undefined
        if (!report || report.customerId !== customerId) return errorPage("Report not found for this customer.", 404)
        period = parsePeriodToMonthKey(report.period, report.date) || monthKeyFromDate(report.date) || ""
      }
      if (!/^\d{4}-\d{2}$/.test(period)) return errorPage("Choose a month for the report.", 400)

      // Same as the monthly email: cumulative from installation through the end of that month.
      const options = { period }
      if (format === "location") {
        const { buffer, filename } = await generateLocationWiseExcel(customerId, options)
        return fileResponse(buffer, filename, XLSX, false)
      }
      if (format === "excel") {
        const { buffer, filename } = await generateImpactReportExcel(customerId, options)
        return fileResponse(buffer, filename, XLSX, false)
      }
      const { pdfBuffer, filename } = await generateImpactReportPdf(customerId, options)
      return fileResponse(pdfBuffer, filename, "application/pdf", !download)
    }

    return errorPage("Unknown document type.", 400)
  } catch (e) {
    if (e instanceof NotGroupClientError) return errorPage(e.message, 400)
    console.error("Customer profile document error:", e)
    return errorPage(e instanceof Error ? e.message : "The document could not be generated.", 500)
  }
}
