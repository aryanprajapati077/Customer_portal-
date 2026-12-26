import { NextResponse } from "next/server"
import { clearAdminCookies } from "@/lib/admin-auth"
import { withAuthAudit } from "@/lib/audit-log"

async function handlePOST() {
  const res = NextResponse.json({ success: true })
  clearAdminCookies(res)
  return res
}

export const POST = withAuthAudit("logout", handlePOST)
