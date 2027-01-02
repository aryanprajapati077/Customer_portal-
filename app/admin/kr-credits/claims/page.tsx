"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Gift, Loader2, RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { AdminPageHeader, AdminSearchInput } from "@/components/admin/admin-list-card"
import { AdminDetailSheet, AdminSheetField, AdminSheetSection } from "@/components/admin/admin-detail-sheet"
import { claimDate, daysAgo, KrClaimPanel, rupees } from "@/components/admin/kr-claim-panel"
import type { KrClaimRow } from "@/lib/kr-claims"

const FILTERS = {
  all: { label: "All", test: () => true },
  ready: { label: "Ready to claim", test: (r: KrClaimRow) => r.balance >= 1 && !r.krCreditsLocked },
  never: { label: "Never claimed", test: (r: KrClaimRow) => r.claimCount === 0 },
  claimed: { label: "Claimed before", test: (r: KrClaimRow) => r.claimCount > 0 },
}
type Filter = keyof typeof FILTERS

export default function KrClaimsPage() {
  const [rows, setRows] = useState<KrClaimRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [q, setQ] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await fetch("/api/admin/kr-claims")
      const data = await res.json()
      if (!data?.success) throw new Error(data?.error || "Could not load KR claims")
      setRows(data.clients || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load KR claims")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase()
    return rows.filter(
      (r) =>
        FILTERS[filter].test(r) &&
        (!s ||
          [r.companyName, r.tradeName, r.reminderEmail, r.id].some((v) =>
            String(v || "").toLowerCase().includes(s),
          )),
    )
  }, [rows, q, filter])

  const selected = rows.find((r) => r.id === selectedId) || null

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={<Gift />}
        title="KR Claims"
        description="See when each client last claimed their KR credits, and remind the ones who forgot"
        search={
          <AdminSearchInput value={q} onChange={setQ} placeholder="Search brand name, trade name or email..." />
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(FILTERS) as Filter[]).map((key) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant={filter === key ? "default" : "outline"}
            className={filter === key ? "rounded-full bg-[#1B7339] hover:bg-[#145a2c]" : "rounded-full"}
            onClick={() => setFilter(key)}
          >
            {FILTERS[key].label} ({rows.filter(FILTERS[key].test).length})
          </Button>
        ))}
        <Button variant="outline" size="icon" aria-label="Refresh" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
        <Link href="/admin/kr-credits" className="ml-auto text-[13px] font-semibold text-[#1B7339] hover:underline">
          ← Back to KR Credits
        </Link>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
      ) : null}

      <div className="overflow-x-auto rounded-[14px] border border-[#ebe9e4] bg-white">
        <table className="w-full min-w-[900px] text-left text-[13px]">
          <thead className="bg-[#F7FBF7] text-[11px] uppercase tracking-wide text-[#5A6B5E]">
            <tr>
              <th className="px-3 py-2">Customer</th>
              <th className="px-3 py-2">Balance</th>
              <th className="px-3 py-2">Last claim</th>
              <th className="px-3 py-2">Total claimed</th>
              <th className="px-3 py-2">Last reminder</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[#6B6B6B]">
                  {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : "No clients in this filter."}
                </td>
              </tr>
            ) : (
              visible.map((r) => (
                <tr
                  key={r.id}
                  className="cursor-pointer border-t border-[#f0eee9] align-top hover:bg-[#F7FBF7]"
                  onClick={() => setSelectedId(r.id)}
                >
                  <td className="px-3 py-3">
                    <div className="font-medium text-[#141414]">{r.companyName}</div>
                    <div className="text-[12px] text-[#6B6B6B]">
                      {r.id}
                      {r.tradeName ? ` · ${r.tradeName}` : ""}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-medium">{rupees(r.balance)}</div>
                    {r.krCreditsLocked ? (
                      <Badge className="mt-1 bg-[#FFF4E5] text-[#C2410C] hover:bg-[#FFF4E5]">Locked</Badge>
                    ) : null}
                  </td>
                  <td className="px-3 py-3">
                    {r.lastClaimAt ? (
                      <>
                        <div>
                          {claimDate(r.lastClaimAt)} · {rupees(r.lastClaimAmount)}
                        </div>
                        <div className="text-[12px] text-[#6B6B6B]">{daysAgo(r.lastClaimAt)}</div>
                      </>
                    ) : (
                      "Never"
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {rupees(r.totalClaimed)}
                    <div className="text-[12px] text-[#6B6B6B]">
                      {r.claimCount} {r.claimCount === 1 ? "claim" : "claims"}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    {r.lastReminderAt ? (
                      <>
                        <div>{claimDate(r.lastReminderAt)}</div>
                        <div className="text-[12px] text-[#6B6B6B]">{daysAgo(r.lastReminderAt)}</div>
                      </>
                    ) : (
                      "Never"
                    )}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="rounded-full"
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelectedId(r.id)
                      }}
                    >
                      View
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <AdminDetailSheet
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        title={selected?.companyName || ""}
        description={selected?.id}
      >
        {selected ? (
          <>
            <AdminSheetSection title="Credits">
              <AdminSheetField
                label="KR balance"
                value={`${rupees(selected.balance)} · ${selected.krCreditsLocked ? "Locked" : "Unlocked"}`}
              />
            </AdminSheetSection>
            <KrClaimPanel
              customerId={selected.id}
              balance={selected.balance}
              locked={selected.krCreditsLocked}
              onSent={(client) => setRows((prev) => prev.map((r) => (r.id === client.id ? client : r)))}
            />
          </>
        ) : null}
      </AdminDetailSheet>
    </div>
  )
}
