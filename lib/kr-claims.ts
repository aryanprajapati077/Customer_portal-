import { sql } from "@/lib/db"
import { ensureEmailDeliveryLogTable } from "@/lib/email-delivery-log"
import { ensureKrCreditsLockColumns } from "@/lib/kr-credits-lock"

/** Template id, and the `kind` its sends are logged under in EmailDeliveryLog. */
export const KR_CLAIM_REMINDER = "kr_claim_reminder" as const

export type KrClaimRow = {
  id: string
  companyName: string
  tradeName: string | null
  /** Address the reminder goes to: primary POC, else the login email. */
  reminderEmail: string
  contactName: string | null
  balance: number
  krCreditsLocked: boolean
  claimCount: number
  totalClaimed: number
  lastClaimAt: string | null
  lastClaimAmount: number | null
  lastClaimOrder: string | null
  reminderCount: number
  lastReminderAt: string | null
}

/**
 * One row per client that has KR credits or has claimed before.
 * A claim is a shop order paid with KR credits that was not cancelled (cancelling refunds it).
 */
export async function listKrClaims(customerId?: string): Promise<KrClaimRow[]> {
  await ensureKrCreditsLockColumns()
  await ensureEmailDeliveryLogTable()
  return sql.query<KrClaimRow>(
    `
    WITH claims AS (
      SELECT "customerId", "orderNumber", subtotal, "createdAt",
             ROW_NUMBER() OVER (PARTITION BY "customerId" ORDER BY "createdAt" DESC, id DESC) AS rn,
             COUNT(*) OVER (PARTITION BY "customerId") AS cnt,
             SUM(subtotal) OVER (PARTITION BY "customerId") AS total
      FROM "ShopOrder"
      WHERE "useKrCredits" = true AND LOWER(status) <> 'cancelled'
        AND ($1::text IS NULL OR "customerId" = $1)
    ),
    reminders AS (
      SELECT "customerId", COUNT(*) AS cnt, MAX("createdAt") AS last
      FROM "EmailDeliveryLog"
      WHERE kind = $2 AND "emailRole" = 'to' AND status NOT IN ('failed', 'bounced')
        AND ($1::text IS NULL OR "customerId" = $1)
      GROUP BY "customerId"
    )
    SELECT c.id, c."companyName", c."tradeName",
           LOWER(TRIM(COALESCE(NULLIF(TRIM(c."primaryPocEmail"), ''), c.email, ''))) AS "reminderEmail",
           COALESCE(NULLIF(TRIM(c."primaryPocName"), ''), NULLIF(TRIM(c."contactPerson"), '')) AS "contactName",
           FLOOR(COALESCE(c."kraftrebornCredits", 0))::float8 AS balance,
           COALESCE(c."krCreditsLocked", false) AS "krCreditsLocked",
           COALESCE(cl.cnt, 0)::int AS "claimCount",
           COALESCE(cl.total, 0)::float8 AS "totalClaimed",
           cl."createdAt" AS "lastClaimAt",
           cl.subtotal::float8 AS "lastClaimAmount",
           cl."orderNumber" AS "lastClaimOrder",
           COALESCE(r.cnt, 0)::int AS "reminderCount",
           r.last AS "lastReminderAt"
    FROM "Customer" c
    LEFT JOIN claims cl ON cl."customerId" = c.id AND cl.rn = 1
    LEFT JOIN reminders r ON r."customerId" = c.id
    WHERE CASE WHEN $1::text IS NULL
               THEN COALESCE(c."kraftrebornCredits", 0) >= 1 OR cl."customerId" IS NOT NULL
               ELSE c.id = $1 END
    ORDER BY balance DESC, c."companyName" ASC
    `,
    [customerId || null, KR_CLAIM_REMINDER],
  )
}
