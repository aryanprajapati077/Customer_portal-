import React from "react"
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer"
import { sql } from "@/lib/db"
import { syncServiceCertificate } from "@/lib/sync-certificates"
import { CertificateOfServicesPdf } from "@/lib/certificate-of-services-pdf"
import { getIndianFiscalYear } from "@/lib/kraftreborn"
import { parseLocation, formatCustomerCode } from "@/lib/esg-metrics"
import {
  BUTTS_PER_KG,
  MICROPLASTIC_RATIO,
  RECYCLED_PERCENT,
  certificateQrDataUrl,
  certificateVerifyUrl,
  formatCertDate,
  recordCertificateSnapshot,
} from "@/lib/certificate-verify"

export async function generateServiceCertificatePdf(customerId: string, certificateId?: string) {
  const sync = await syncServiceCertificate(customerId)
  if (!("id" in sync) || !sync.id) {
    throw new Error("Certificate could not be prepared. Please contact support@buffindia.com.")
  }

  const id = certificateId || sync.id
  const certRows = await sql`
    SELECT * FROM "Certificate" WHERE id = ${id} LIMIT 1
  `
  const cert = certRows[0] as Record<string, unknown> | undefined
  if (!cert) throw new Error("Certificate not found after sync")

  const ownerCustomerId = String(cert.customerId || customerId)
  if (certificateId && ownerCustomerId !== customerId) {
    throw new Error("Certificate does not belong to customer")
  }

  const customerRows = await sql`
    SELECT id, email, "companyName", "contactPerson", address, "logoUrl", "tradeName", city, state,
           COALESCE(phone, "primaryPocNumber") AS phone
    FROM "Customer" WHERE id = ${ownerCustomerId} LIMIT 1
  `
  const customer = customerRows[0] as {
    id: string
    email: string
    companyName: string
    contactPerson?: string | null
    address?: string | null
    logoUrl?: string | null
    tradeName?: string | null
    city?: string | null
    state?: string | null
    phone?: string | null
  }
  if (!customer) throw new Error(`Customer ${customerId} not found`)

  const totalWaste = Number(sync.totalWaste) || 0
  const cigaretteButts = Math.round(totalWaste * BUTTS_PER_KG)
  const microplasticUpcycledKg = +(totalWaste * MICROPLASTIC_RATIO).toFixed(2)

  const location =
    [customer.city, customer.state].filter(Boolean).join(", ") ||
    parseLocation(customer.address).replace("\n", ", ")

  const certificateNumber = String(cert.certificateNumber || sync.certNumber || "").trim()
  if (!certificateNumber) throw new Error("Certificate number missing")

  const issueRaw = (sync as { issueDate?: Date }).issueDate || cert.issueDate || new Date()
  const issueDateObj = issueRaw instanceof Date ? issueRaw : new Date(String(issueRaw))
  const validRaw = (sync as { validUntil?: Date }).validUntil || cert.validUntil
  let validUntilObj: Date | null = validRaw instanceof Date ? validRaw : validRaw ? new Date(String(validRaw)) : null
  if (!validUntilObj || Number.isNaN(validUntilObj.getTime())) {
    validUntilObj = new Date(issueDateObj)
    validUntilObj.setFullYear(validUntilObj.getFullYear() + 1)
  }

  const companyName = customer.companyName?.trim() || customer.tradeName?.trim() || "Partner Organization"
  const verifyUrl = certificateVerifyUrl(certificateNumber)
  const data = {
    certificateNumber,
    companyName,
    location: location && location !== "Not provided" ? location : "India",
    fiscalYear: getIndianFiscalYear(),
    totalWasteKg: totalWaste,
    cigaretteButts,
    microplasticUpcycledKg,
    recycledPercent: RECYCLED_PERCENT,
    issuedBy: "Ketan Prajapati",
    issueDate: formatCertDate(issueDateObj),
    validTill: formatCertDate(validUntilObj),
    customerId: formatCustomerCode(customer.id) || customer.id,
    logoUrl: null,
    verifyUrl,
    qrDataUrl: await certificateQrDataUrl(certificateNumber),
    phone: customer.phone || "+91 9512120366",
  }

  const pdfBuffer = await renderToBuffer(
    React.createElement(CertificateOfServicesPdf, { data }) as unknown as React.ReactElement<DocumentProps>,
  )

  // Save exactly what is printed so the QR verification page shows the same figures.
  await recordCertificateSnapshot({
    certificateNumber,
    certificateId: String(cert.id),
    customerId: customer.id,
    companyName,
    location: data.location,
    totalWasteKg: totalWaste,
    cigaretteButts,
    microplasticKg: microplasticUpcycledKg,
    recycledPercent: RECYCLED_PERCENT,
    issueDate: issueDateObj,
    validUntil: validUntilObj,
  })

  const certName = "Certificate of Clean Environmental Partnership"

  return {
    pdfBuffer: Buffer.from(pdfBuffer),
    filename: `${customer.companyName.replace(/\s+/g, "-")}-Clean-Environmental-Partnership.pdf`,
    data,
    customer: {
      id: customer.id,
      email: customer.email,
      companyName: customer.companyName,
      contactPerson: customer.contactPerson || null,
      tradeName: customer.tradeName || null,
    },
    certificate: {
      id: String(cert.id),
      name: String(cert.name || certName),
      type: String(cert.type || "services"),
      certificateNumber: data.certificateNumber,
    },
  }
}
