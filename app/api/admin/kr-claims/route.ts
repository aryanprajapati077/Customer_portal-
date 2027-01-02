import { type NextRequest, NextResponse } from "next/server"
import { requireAdminSession } from "@/lib/admin-auth-server"
import { hasAdminPermission } from "@/lib/admin-permissions"
import { withAudit } from "@/lib/audit-log"
import { KR_CLAIM_REMINDER, listKrClaims } from "@/lib/kr-claims"
import { prisma } from "@/lib/prisma"
import { sendNotificationEmail } from "@/lib/send-notification-email"

const fail = (error: string, status: number) =>
  NextResponse.json({ success: false, error }, { status })

async function canUseKrCredits(request: NextRequest) {
  const session = await requireAdminSession(request)
  return Boolean(session && hasAdminPermission(session.role, session.permissions, "kr-credits"))
}

/** All clients' claim summary, or one client's summary plus claim history with ?customerId= */
export async function GET(request: NextRequest) {
  try {
    if (!(await canUseKrCredits(request))) return fail("Not allowed", 403)

    const customerId = String(request.nextUrl.searchParams.get("customerId") || "").trim()
    if (!customerId) return NextResponse.json({ success: true, clients: await listKrClaims() })

    const [clients, orders] = await Promise.all([
      listKrClaims(customerId),
      prisma.shopOrder.findMany({
        where: { customerId, useKrCredits: true },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          subtotal: true,
          createdAt: true,
          items: { select: { productName: true, quantity: true } },
        },
      }),
    ])
    if (!clients[0]) return fail("Customer not found", 404)
    return NextResponse.json({ success: true, client: clients[0], orders })
  } catch (error) {
    console.error("kr-claims GET:", error)
    return fail("Could not load KR claims", 500)
  }
}

/** Email one client a reminder to claim their KR credits. */
async function handlePOST(request: NextRequest) {
  try {
    if (!(await canUseKrCredits(request))) return fail("Not allowed", 403)

    const body = await request.json().catch(() => null)
    const customerId = String(body?.customerId || "").trim()
    if (!customerId) return fail("customerId required", 400)

    const [client] = await listKrClaims(customerId)
    if (!client) return fail("Customer not found", 404)
    if (client.balance < 1) return fail("This client has no KR credits to claim.", 400)
    if (client.krCreditsLocked) {
      return fail("Credits are locked, so the client cannot claim yet. Unlock them first.", 400)
    }
    if (!client.reminderEmail.includes("@")) return fail("This client has no email address.", 400)

    // Sent now rather than queued, so the admin sees whether it really went out.
    const result = await sendNotificationEmail({
      templateId: KR_CLAIM_REMINDER,
      to: client.reminderEmail,
      queue: false,
      vars: {
        name: client.contactName?.split(" ")[0] || client.companyName || "Partner",
        company: client.companyName || "your account",
        balance: client.balance.toLocaleString("en-IN"),
        customerId: client.id,
      },
    })
    if (!("sent" in result) || !result.sent) {
      const reason = "reason" in result ? result.reason : ""
      if (reason === "disabled") {
        return fail("This email is turned off. Turn on KraftReborn Claim Reminder in Email On/Off.", 409)
      }
      return fail("Email could not be sent. The email service is not set up.", 502)
    }

    const [updated] = await listKrClaims(customerId)
    return NextResponse.json({ success: true, sentTo: client.reminderEmail, client: updated })
  } catch (error) {
    console.error("kr-claims POST:", error)
    return fail("Email could not be sent. Please try again.", 502)
  }
}

export const POST = withAudit("kr-claim-reminder", handlePOST)
