import { type NextRequest, NextResponse } from "next/server"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { hasAdminPermission } from "@/lib/admin-permissions"
import {
  VAULT_MAX_BYTES,
  cleanFolderName,
  createVaultFolder,
  customerExists,
  deleteVaultFile,
  deleteVaultFolder,
  getVaultFileRecord,
  listVault,
  listVaultCustomers,
  moveVaultFile,
  onboardingSummary,
  parseFy,
  saveVaultFile,
} from "@/lib/vault"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const fail = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status })

async function auth(request: NextRequest) {
  const session = await requireAdminSession(request)
  if (!session) return { res: fail("Unauthorized", 401) }
  if (!hasAdminPermission(session.role, session.permissions, "vault")) return { res: fail("Forbidden", 403) }
  return { session }
}

/** ?customerId=… → that customer's years, folders and files; otherwise the customer list with file counts. */
export async function GET(request: NextRequest) {
  const a = await auth(request)
  if (a.res) return a.res
  const sp = request.nextUrl.searchParams
  try {
    const customerId = sp.get("customerId")
    if (customerId) {
      if (!(await customerExists(customerId))) return fail("Customer not found", 404)
      return NextResponse.json({ success: true, ...(await listVault(customerId)), maxBytes: VAULT_MAX_BYTES })
    }
    const [customers, onboarding] = await Promise.all([listVaultCustomers(sp.get("q") || ""), onboardingSummary()])
    return NextResponse.json({ success: true, customers, onboarding })
  } catch (e) {
    console.error("Vault GET error:", e)
    return fail("Server error", 500)
  }
}

const cleanFy = (raw: unknown) => (parseFy(raw) == null ? null : String(raw).trim())

/** A readable reason for a storage failure, so a misconfigured bucket is obvious in the UI. */
function storageErrorMessage(e: unknown) {
  const err = e as { name?: string; Code?: string; message?: string }
  const code = `${err?.name || ""} ${err?.Code || ""} ${err?.message || ""}`
  if (/not configured/i.test(code)) return "Vault storage is not configured: VAULT_R2_* variables are missing on this deployment."
  if (/InvalidAccessKeyId|SignatureDoesNotMatch|Unauthorized/i.test(code))
    return "Vault storage rejected the keys: check VAULT_R2_ACCESS_KEY_ID and VAULT_R2_SECRET_ACCESS_KEY."
  if (/NoSuchBucket/i.test(code)) return "Vault bucket not found: check VAULT_R2_BUCKET_NAME."
  if (/AccessDenied/i.test(code)) return "Vault storage denied access: the R2 token needs read and write on the vault bucket."
  return `Upload failed${err?.name ? ` (${err.name})` : ""}`
}

/** Multipart upload: customerId, fy ("2025-26"), folder, file (one or more). */
export async function POST(request: NextRequest) {
  const a = await auth(request)
  if (a.res) return a.res
  const form = await request.formData().catch(() => null)
  if (!form) return fail("Upload too large or invalid (max 4 MB per upload)", 413)
  const customerId = String(form.get("customerId") || "")
  const fy = cleanFy(form.get("fy"))
  const folder = cleanFolderName(form.get("folder"))
  if (!customerId || !fy || !folder) return fail("Customer, year and folder are required")
  const files = form.getAll("file").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f)
  if (!files.length) return fail("Choose a file to upload")
  const tooBig = files.find((f) => f.size > VAULT_MAX_BYTES)
  if (tooBig) return fail(`${tooBig.name} is larger than 4 MB`, 413)
  try {
    if (!(await customerExists(customerId))) return fail("Customer not found", 404)
    const saved = []
    for (const f of files) {
      saved.push(
        await saveVaultFile({
          customerId,
          fy,
          folder,
          fileName: f.name,
          contentType: f.type,
          body: Buffer.from(await f.arrayBuffer()),
          uploadedBy: a.session.name || a.session.email,
        }),
      )
    }
    return NextResponse.json({ success: true, files: saved })
  } catch (e) {
    console.error("Vault upload error:", e)
    return fail(storageErrorMessage(e), 500)
  }
}

/** { action: "create-folder", customerId, fy, name } · { action: "move", id, folder, fy? } */
export async function PATCH(request: NextRequest) {
  const a = await auth(request)
  if (a.res) return a.res
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return fail("Invalid body")
  try {
    if (body.action === "create-folder") {
      const customerId = String(body.customerId || "")
      const fy = cleanFy(body.fy)
      const name = cleanFolderName(body.name)
      if (!customerId || !fy || !name) return fail("Year and folder name are required")
      if (!(await customerExists(customerId))) return fail("Customer not found", 404)
      await createVaultFolder(customerId, fy, name)
      return NextResponse.json({ success: true, name })
    }
    if (body.action === "move") {
      const folder = cleanFolderName(body.folder)
      const fy = body.fy == null ? undefined : cleanFy(body.fy)
      if (!body.id || !folder || fy === null) return fail("File and folder are required")
      if (!(await moveVaultFile(String(body.id), folder, fy))) return fail("File not found", 404)
      return NextResponse.json({ success: true })
    }
    return fail("Unknown action")
  } catch (e) {
    console.error("Vault PATCH error:", e)
    return fail("Server error", 500)
  }
}

/** ?id=… deletes a file · ?customerId=…&fy=…&folder=… deletes an empty custom folder. */
export async function DELETE(request: NextRequest) {
  const a = await auth(request)
  if (a.res) return a.res
  const sp = request.nextUrl.searchParams
  try {
    const id = sp.get("id")
    if (id) {
      if (!(await getVaultFileRecord(id))) return fail("File not found", 404)
      await deleteVaultFile(id)
      return NextResponse.json({ success: true })
    }
    const customerId = sp.get("customerId")
    const fy = cleanFy(sp.get("fy"))
    const folder = cleanFolderName(sp.get("folder"))
    if (customerId && fy && folder) {
      if (!(await deleteVaultFolder(customerId, fy, folder))) return fail("Folder still has files — delete or move them first")
      return NextResponse.json({ success: true })
    }
    return fail("Nothing to delete")
  } catch (e) {
    console.error("Vault DELETE error:", e)
    return fail("Server error", 500)
  }
}
