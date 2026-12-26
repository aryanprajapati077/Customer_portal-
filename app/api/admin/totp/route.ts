import { type NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { generateTotpSecret, getTotpUri, totpQrDataUrl, verifyTotp, formatTotpSecretForDisplay } from "@/lib/admin-totp"
import { withAudit } from "@/lib/audit-log"

export async function GET(request: NextRequest) {
  const session = await requireAdminSession(request)
  if (!session) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const user = await prisma.adminUser.findUnique({
    where: { id: session.id },
    select: { totpEnabled: true },
  })

  return NextResponse.json(
    {
      success: true,
      totpEnabled: user?.totpEnabled ?? false,
    },
    {
      headers: {
        "Cache-Control": "private, max-age=5",
      },
    },
  )
}

async function handlePOST(request: NextRequest) {
  const session = await requireAdminSession(request)
  if (!session) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json()
    const action = String(body.action || "setup")

    if (action === "setup") {
      const secret = generateTotpSecret()
      const uri = getTotpUri(secret, session.email)
      const qrDataUrl = await totpQrDataUrl(uri)
      await prisma.adminUser.update({
        where: { id: session.id },
        data: { totpSecret: secret, totpEnabled: false },
      })
      return NextResponse.json({
        success: true,
        secret,
        secretFormatted: formatTotpSecretForDisplay(secret),
        uri,
        qrDataUrl,
      })
    }

    if (action === "enable") {
      const code = String(body.code || "").trim()
      const user = await prisma.adminUser.findUnique({
        where: { id: session.id },
        select: { totpSecret: true },
      })
      if (!user?.totpSecret) {
        return NextResponse.json({ success: false, error: "Run setup first" }, { status: 400 })
      }
      if (!(await verifyTotp(user.totpSecret, code))) {
        return NextResponse.json({ success: false, error: "Invalid code" }, { status: 400 })
      }
      await prisma.adminUser.update({
        where: { id: session.id },
        data: { totpEnabled: true },
      })
      return NextResponse.json({ success: true, message: "Authenticator enabled" })
    }

    if (action === "disable") {
      const code = String(body.code || "").trim()
      const user = await prisma.adminUser.findUnique({
        where: { id: session.id },
        select: { totpSecret: true, totpEnabled: true },
      })
      if (!user?.totpSecret || !user.totpEnabled) {
        return NextResponse.json({ success: false, error: "Authenticator not enabled" }, { status: 400 })
      }
      if (!(await verifyTotp(user.totpSecret, code))) {
        return NextResponse.json({ success: false, error: "Invalid code" }, { status: 400 })
      }
      await prisma.adminUser.update({
        where: { id: session.id },
        data: { totpEnabled: false, totpSecret: null },
      })
      return NextResponse.json({ success: true, message: "Authenticator disabled" })
    }

    return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 })
  } catch (error) {
    console.error("Admin TOTP error:", error)
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}

export const POST = withAudit("authenticator", handlePOST)
