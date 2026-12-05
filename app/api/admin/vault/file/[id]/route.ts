import { type NextRequest, NextResponse } from "next/server"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { hasAdminPermission } from "@/lib/admin-permissions"
import { getVaultFileRecord, readVaultObject } from "@/lib/vault"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Types a browser can show safely inline; everything else is forced to download.
const INLINE = /^(application\/pdf|image\/(png|jpe?g|gif|webp)|text\/plain)$/i

/** Streams a vault file to a signed-in admin. ?download=1 forces a download. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdminSession(request)
  if (!session) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  if (!hasAdminPermission(session.role, session.permissions, "vault")) {
    return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 })
  }
  const { id } = await params
  const rec = await getVaultFileRecord(id)
  if (!rec) return NextResponse.json({ success: false, error: "File not found" }, { status: 404 })
  try {
    const body = await readVaultObject(rec.key)
    const inline = INLINE.test(rec.contentType) && request.nextUrl.searchParams.get("download") !== "1"
    const encoded = encodeURIComponent(rec.name)
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": inline ? rec.contentType : "application/octet-stream",
        "Content-Length": String(body.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encoded}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      },
    })
  } catch (e) {
    console.error("Vault file read error:", e)
    return NextResponse.json({ success: false, error: "File could not be read" }, { status: 500 })
  }
}
