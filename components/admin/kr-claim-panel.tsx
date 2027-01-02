"use client"

import { useEffect, useState } from "react"
import { Loader2, Mail } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AdminSheetField, AdminSheetSection } from "@/components/admin/admin-detail-sheet"
import type { KrClaimRow } from "@/lib/kr-claims"

type ClaimOrder = {
  id: string
  orderNumber: string
  status: string
  subtotal: number
  createdAt: string
  items: { productName: string; quantity: number }[]
}

export const rupees = (n: number | null | undefined) =>
  `₹${Math.floor(Number(n) || 0).toLocaleString("en-IN")}`

export const claimDate = (value: string) =>
  new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  })

export function daysAgo(value: string) {
  const days = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000))
  return days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`
}

/** Email button, last claim and claim history for one client. Used in the customer sheets. */
export function KrClaimPanel({
  customerId,
  balance,
  locked,
  onSent,
}: {
  customerId: string
  /** Live values from the page, which can change while the sheet is open. */
  balance: number
  locked: boolean
  onSent?: (client: KrClaimRow) => void
}) {
  const [client, setClient] = useState<KrClaimRow | null>(null)
  const [orders, setOrders] = useState<ClaimOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setClient(null)
    setOrders([])
    setMessage(null)
    setLoading(true)
    fetch(`/api/admin/kr-claims?customerId=${encodeURIComponent(customerId)}`, {
      signal: controller.signal,
    })
      .then((res) => res.json())
      .then((data) => {
        if (!data?.success) throw new Error(data?.error || "Could not load claims")
        setClient(data.client)
        setOrders(data.orders || [])
        setLoading(false)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setMessage({ ok: false, text: err instanceof Error ? err.message : "Could not load claims" })
        setLoading(false)
      })
    return () => controller.abort()
  }, [customerId])

  const sendReminder = async () => {
    if (!client) return
    const previous = client.lastReminderAt
      ? `\n\nLast reminder was sent ${daysAgo(client.lastReminderAt)}.`
      : ""
    if (!confirm(`Send claim reminder to ${client.reminderEmail}?${previous}`)) return
    setSending(true)
    setMessage(null)
    try {
      const res = await fetch("/api/admin/kr-claims", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId }),
      })
      const data = await res.json()
      if (!data?.success) throw new Error(data?.error || "Email could not be sent")
      setClient(data.client)
      setMessage({ ok: true, text: `Reminder sent to ${data.sentTo}` })
      onSent?.(data.client)
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Email could not be sent" })
    } finally {
      setSending(false)
    }
  }

  const blocked =
    balance < 1
      ? "No credits to claim, so there is nothing to remind about."
      : locked
        ? "Credits are locked. Unlock them before sending a claim reminder."
        : client && !client.reminderEmail.includes("@")
          ? "This client has no email address."
          : null

  return (
    <>
      <AdminSheetSection title="Claim reminder">
        <Button
          type="button"
          className="w-full rounded-lg bg-[#1B7339] hover:bg-[#145a2c]"
          disabled={loading || sending || !client || Boolean(blocked)}
          onClick={() => void sendReminder()}
        >
          {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
          Email
        </Button>
        {message ? (
          <p role="status" className={`text-[12px] ${message.ok ? "text-[#1B7339]" : "text-red-700"}`}>
            {message.text}
          </p>
        ) : null}
        <p className="text-[12px] text-muted-foreground">
          {blocked || (client ? `Reminds ${client.reminderEmail} to claim their credits.` : "")}
        </p>
        {client ? (
          <AdminSheetField
            label="Last reminder"
            value={
              client.lastReminderAt
                ? `${claimDate(client.lastReminderAt)} (${daysAgo(client.lastReminderAt)}) · ${client.reminderCount} sent in total`
                : "Never sent"
            }
          />
        ) : null}
      </AdminSheetSection>

      <AdminSheetSection title="Claim history">
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : client ? (
          <>
            <AdminSheetField
              label="Last claim"
              value={
                client.lastClaimAt
                  ? `${claimDate(client.lastClaimAt)} (${daysAgo(client.lastClaimAt)}) · ${rupees(client.lastClaimAmount)}`
                  : "Never claimed"
              }
            />
            <AdminSheetField
              label="Total claimed"
              value={`${rupees(client.totalClaimed)} in ${client.claimCount} ${client.claimCount === 1 ? "claim" : "claims"}`}
            />
            {orders.map((o) => (
              <div key={o.id} className="rounded-xl border border-[#E2EBE4] bg-white px-3.5 py-2.5 text-[13px]">
                <div className="flex justify-between gap-3 font-medium text-[#141414]">
                  <span>{claimDate(o.createdAt)}</span>
                  <span>{rupees(o.subtotal)}</span>
                </div>
                <p className="mt-1 text-[12px] text-muted-foreground">
                  {o.orderNumber} ·{" "}
                  {o.status.toLowerCase() === "cancelled" ? "Cancelled, not counted" : o.status.replace(/_/g, " ")}
                </p>
                <p className="text-[12px] text-muted-foreground">
                  {o.items.map((i) => `${i.productName} × ${i.quantity}`).join(", ")}
                </p>
              </div>
            ))}
          </>
        ) : null}
      </AdminSheetSection>
    </>
  )
}
