import { type NextRequest, NextResponse } from "next/server"
import React from "react"
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { hasAdminPermission } from "@/lib/admin-permissions"
import { coercePreService } from "@/lib/preservice"
import { PreServiceDocument } from "@/lib/preservice-pdf"
import { coerceQuotation, computeQuotation, quotationErrors } from "@/lib/quotation"
import { QuotationDocument } from "@/lib/quotation-pdf"
import { ONBOARDING_ID, cleanFolderName, customerExists, fyOf, listVaultCustomers, saveVaultFile } from "@/lib/vault"
import { withAudit } from "@/lib/audit-log"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

const fail = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status })
const safe = (s: string) => s.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "Client"

/**
 * Files a quotation / pre-service proposal PDF into the vault when it is saved. Gated on the
 * quotations permission (the people who make these documents), not on vault access.
 */
async function auth(request: NextRequest) {
  const session = await requireAdminSession(request)
  if (!session) return { res: fail("Unauthorized", 401) }
  if (!hasAdminPermission(session.role, session.permissions, "quotations")) return { res: fail("Forbidden", 403) }
  return { session }
}

/** ?q=… → customers to pick a folder from. */
export async function GET(request: NextRequest) {
  const a = await auth(request)
  if (a.res) return a.res
  try {
    const rows = await listVaultCustomers(request.nextUrl.searchParams.get("q") || "")
    return NextResponse.json({
      success: true,
      customers: rows.slice(0, 50).map((r) => ({ id: r.id, companyName: r.companyName, city: r.city })),
    })
  } catch (e) {
    console.error("Save-document GET error:", e)
    return fail("Server error", 500)
  }
}

/**
 * { kind: "preservice" | "quotation", config, target: "customer" | "onboarding",
 *   customerId?, folder? (customer: vault folder, default Sales · onboarding: client name) }
 */
async function handlePOST(request: NextRequest) {
  const a = await auth(request)
  if (a.res) return a.res
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return fail("Invalid body")

  let customerId: string
  let folder: string | null
  if (body.target === "onboarding") {
    customerId = ONBOARDING_ID
    folder = cleanFolderName(body.folder)
    if (!folder) return fail("Client name is required for the onboarding folder")
  } else {
    customerId = String(body.customerId || "")
    folder = cleanFolderName(body.folder || "Sales")
    if (!customerId || !folder) return fail("Choose a customer")
  }

  try {
    if (!(await customerExists(customerId))) return fail("Customer not found", 404)

    let buf: Buffer
    let fileName: string
    if (body.kind === "preservice") {
      const c = coercePreService(body.config)
      if (!c.name) return fail("Client / property name is required")
      buf = await renderToBuffer(React.createElement(PreServiceDocument, { config: c }) as unknown as React.ReactElement<DocumentProps>)
      fileName = `Pre-Service-Proposal-${safe(c.refNo)}-${safe(c.name)}.pdf`
    } else if (body.kind === "quotation") {
      const c = coerceQuotation(body.config)
      const errs = quotationErrors(c)
      if (errs.length) return fail(errs.join(" · "))
      buf = await renderToBuffer(React.createElement(QuotationDocument, { config: c }) as unknown as React.ReactElement<DocumentProps>)
      fileName = `Proposal-${safe(c.piNo)}-${safe(c.clientName)}-${computeQuotation(c).kioskLabel.replace(/[^a-zA-Z]+/g, "-")}.pdf`
    } else {
      return fail("Unknown document")
    }

    const file = await saveVaultFile({
      customerId,
      fy: fyOf(),
      folder,
      fileName,
      contentType: "application/pdf",
      body: buf,
      uploadedBy: a.session.name || a.session.email,
    })
    return NextResponse.json({ success: true, file })
  } catch (e) {
    console.error("Save-document error:", e)
    return fail(e instanceof Error && /not configured/i.test(e.message) ? e.message : "Could not save to the vault", 500)
  }
}

export const POST = withAudit("vault-document", handlePOST)
