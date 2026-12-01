import { type NextRequest, NextResponse } from "next/server"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { hasAdminPermission } from "@/lib/admin-permissions"
import { certificateQrPng, certificateVerifyUrl, normalizeCertificateNumber } from "@/lib/certificate-verify"

/** Static QR PNG for a certificate — encodes the direct verification URL. */
export async function GET(request: NextRequest) {
  const session = await requireAdminSession(request)
  if (!session) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  if (!hasAdminPermission(session.role, session.permissions, "certificates")) {
    return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 })
  }
  const number = normalizeCertificateNumber(request.nextUrl.searchParams.get("certificateNumber"))
  if (!number) return NextResponse.json({ success: false, error: "Invalid certificate number" }, { status: 400 })
  try {
    const png = await certificateQrPng(number)
    return new NextResponse(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Content-Disposition": `attachment; filename="${number}-QR.png"`,
        "Cache-Control": "no-store",
        "X-Verify-Url": certificateVerifyUrl(number),
      },
    })
  } catch (e) {
    console.error("Certificate QR error:", e)
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}
