import { type NextRequest, NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireCustomerSession } from "@/lib/customer-api-auth"
import { hashPassword, normalizePasswordInput, verifyPassword } from "@/lib/password"
import { consumeRateLimit } from "@/lib/rate-limit"

type Login = { id: string; password: string }

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status })

export async function POST(request: NextRequest) {
  try {
    const session = await requireCustomerSession()
    if (!session.ok) return session.response
    const { customerId } = session

    if (!consumeRateLimit(`change-password:${customerId}`, 8, 60_000).ok) {
      return fail("Too many attempts. Please wait a minute and try again.", 429)
    }

    const body = await request.json().catch(() => null)
    // Same clean-up as login, so the saved password always matches what login checks.
    const current = normalizePasswordInput(body?.currentPassword)
    const next = normalizePasswordInput(body?.newPassword)
    if (!current) return fail("Enter your current password", 400)
    if (next.length < 6) return fail("New password must be at least 6 characters", 400)
    if (Buffer.byteLength(next) > 72) return fail("New password is too long", 400)
    if (next === current) return fail("New password must be different from the current one", 400)

    // The session only identifies the organization, which can have several logins (the main
    // account plus dashboard users). The current password tells us which one is changing.
    const [main, users] = await Promise.all([
      sql<Login>`SELECT id, password FROM "Customer" WHERE id = ${customerId} LIMIT 1`,
      sql<Login>`
        SELECT id, password FROM "CustomerPortalUser" WHERE "customerId" = ${customerId} AND active = true
      `.catch((err: { code?: string }) => {
        if (err.code === "42P01") return [] as Login[] // table is created with the first dashboard user
        throw err
      }),
    ])
    const logins = [
      ...main.map((l) => ({ ...l, isMain: true })),
      ...users.map((l) => ({ ...l, isMain: false })),
    ]
    const checks = await Promise.all(logins.map((l) => verifyPassword(current, l.password)))
    const matches = logins.filter((_, i) => checks[i])

    if (matches.length === 0) return fail("Current password is incorrect", 400)
    if (matches.length > 1) {
      return fail("We could not tell which login to update. Please contact BuffIndia support.", 409)
    }

    const login = matches[0]!
    const hash = await hashPassword(next)
    if (login.isMain) {
      await sql`UPDATE "Customer" SET password = ${hash}, "updatedAt" = CURRENT_TIMESTAMP WHERE id = ${login.id}`
    } else {
      await sql`
        UPDATE "CustomerPortalUser" SET password = ${hash}, "updatedAt" = CURRENT_TIMESTAMP WHERE id = ${login.id}
      `
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Error changing customer password:", error)
    return fail("Server error", 500)
  }
}
