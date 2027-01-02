"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Coins, Download, Loader2, Lock, LockOpen, Plus, RefreshCw, Pencil } from "lucide-react"
import {
  AdminListCard,
  AdminListRow,
  AdminPageHeader,
  AdminSearchInput,
} from "@/components/admin/admin-list-card"
import {
  AdminDetailSheet,
  AdminSheetField,
  AdminSheetSection,
} from "@/components/admin/admin-detail-sheet"
import { KrClaimPanel } from "@/components/admin/kr-claim-panel"
import { CustomerSearchSelect } from "@/components/admin/customer-search-select"

type CustomerRow = {
  id: string
  companyName: string
  tradeName?: string | null
  email: string
  kraftrebornCredits?: number
  krCreditsLocked?: boolean
  krCreditsLockedAt?: string | null
  krCreditsLockedReason?: string | null
  updatedAt?: string
}

export default function AdminKrCreditsPage() {
  const [customers, setCustomers] = useState<CustomerRow[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState("")
  const [customerId, setCustomerId] = useState("")
  const [amount, setAmount] = useState("")
  const [creditMode, setCreditMode] = useState<"add" | "set">("add")
  const [adding, setAdding] = useState(false)
  const [selected, setSelected] = useState<CustomerRow | null>(null)
  const [sheetAmount, setSheetAmount] = useState("")
  const [sheetMode, setSheetMode] = useState<"add" | "set">("add")
  const [lockingId, setLockingId] = useState<string | null>(null)
  const [listFilter, setListFilter] = useState<"all" | "locked" | "unlocked">("all")
  const [exporting, setExporting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/admin/customers?fields=options&take=1000")
      const data = await res.json()
      if (data?.success && data.customers?.length) {
        setCustomers(data.customers)
        setCustomerId((prev) => prev || data.customers[0].id)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    let list = [...customers].sort(
      (a, b) => Number(b.kraftrebornCredits || 0) - Number(a.kraftrebornCredits || 0),
    )
    if (listFilter === "locked") list = list.filter((c) => c.krCreditsLocked)
    if (listFilter === "unlocked") list = list.filter((c) => !c.krCreditsLocked)
    if (!s) return list
    return list.filter(
      (c) =>
        c.companyName.toLowerCase().includes(s) ||
        (c.tradeName ?? "").toLowerCase().includes(s) ||
        c.email.toLowerCase().includes(s) ||
        c.id.toLowerCase().includes(s),
    )
  }, [customers, q, listFilter])

  const lockedCount = useMemo(
    () => customers.filter((c) => c.krCreditsLocked).length,
    [customers],
  )

  const setLock = async (row: CustomerRow, locked: boolean) => {
    setLockingId(row.id)
    try {
      const res = await fetch("/api/admin/customers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: row.id,
          krCreditsLocked: locked,
          krCreditsLockedReason: locked ? "Service payment pending" : null,
        }),
      })
      const data = await res.json()
      if (!data?.success) {
        alert(data?.error || "Could not update lock")
        return
      }
      const nextLocked = Boolean(data.customer?.krCreditsLocked ?? locked)
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === row.id
            ? {
                ...c,
                krCreditsLocked: nextLocked,
                krCreditsLockedAt: data.customer?.krCreditsLockedAt ?? null,
                krCreditsLockedReason: data.customer?.krCreditsLockedReason ?? null,
              }
            : c,
        ),
      )
      setSelected((s) =>
        s?.id === row.id
          ? {
              ...s,
              krCreditsLocked: nextLocked,
              krCreditsLockedAt: data.customer?.krCreditsLockedAt ?? null,
              krCreditsLockedReason: data.customer?.krCreditsLockedReason ?? null,
            }
          : s,
      )
      if (!locked) {
        await fetch("/api/admin/kr-unlock-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ customerId: row.id, unlock: true }),
        }).catch(() => null)
      }
    } finally {
      setLockingId(null)
    }
  }

  const exportExcel = async () => {
    setExporting(true)
    try {
      const { default: ExcelJS } = await import("exceljs")
      const rows = [...filtered].sort((a, b) =>
        a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: "base" }),
      )
      const wb = new ExcelJS.Workbook()
      const sheet = wb.addWorksheet("KR Credits")
      sheet.columns = [
        { header: "S.No.", key: "sno", width: 7 },
        { header: "Customer ID", key: "id", width: 14 },
        { header: "Brand Name", key: "brand", width: 40 },
        { header: "Trade Name", key: "trade", width: 40 },
        { header: "Complimentary Amount (₹)", key: "amount", width: 26 },
        { header: "Redemption", key: "status", width: 14 },
        { header: "Email", key: "email", width: 34 },
      ]
      rows.forEach((r, i) =>
        sheet.addRow({
          sno: i + 1,
          id: r.id,
          brand: r.companyName || "",
          trade: r.tradeName || "",
          amount: Math.floor(Number(r.kraftrebornCredits) || 0),
          status: r.krCreditsLocked ? "Locked" : "Unlocked",
          email: r.email || "",
        }),
      )
      const total = sheet.addRow({
        brand: "Total",
        amount: rows.reduce((s, r) => s + Math.floor(Number(r.kraftrebornCredits) || 0), 0),
      })
      total.font = { bold: true }
      const head = sheet.getRow(1)
      head.font = { bold: true, color: { argb: "FFFFFFFF" } }
      head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1B7339" } }
      head.alignment = { vertical: "middle" }
      sheet.getColumn("amount").numFmt = "\"₹\"#,##0"
      sheet.views = [{ state: "frozen", ySplit: 1 }]
      sheet.autoFilter = { from: "A1", to: "G1" }

      const buffer = await wb.xlsx.writeBuffer()
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `KR-Credits-${new Date().toISOString().slice(0, 10)}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      alert(e instanceof Error ? e.message : "Could not export Excel")
    } finally {
      setExporting(false)
    }
  }

  const draftCustomer = customers.find((c) => c.id === customerId)

  const applyCredits = async (
    id: string,
    opts: { delta?: number; absolute?: number },
    closeSheet?: boolean,
  ) => {
    const body =
      opts.absolute !== undefined
        ? { id, kraftrebornCredits: opts.absolute }
        : { id, kraftrebornCreditsDelta: opts.delta }

    const res = await fetch("/api/admin/customers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (data?.success && data.customer) {
      const creditFields = {
        kraftrebornCredits: data.customer.kraftrebornCredits,
        krCreditsLocked: Boolean(data.customer.krCreditsLocked),
        krCreditsLockedAt: data.customer.krCreditsLockedAt ?? null,
        krCreditsLockedReason: data.customer.krCreditsLockedReason ?? null,
      }
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === id
            ? { ...c, ...creditFields, updatedAt: data.customer.updatedAt }
            : c,
        ),
      )
      setSelected((s) =>
        s?.id === id ? { ...s, ...creditFields } : s,
      )
      if (closeSheet) setSheetAmount("")
      return true
    }
    alert(data?.error || "Failed to update KR credits")
    return false
  }

  const addCredits = async () => {
    const delta = Math.max(0, Math.floor(Number(amount)))
    if (!customerId || !Number.isFinite(delta) || delta <= 0) return
    setAdding(true)
    try {
      const ok = await applyCredits(customerId, { delta })
      if (ok) setAmount("")
    } finally {
      setAdding(false)
    }
  }

  const setCredits = async () => {
    const next = Math.max(0, Math.floor(Number(amount)))
    if (!customerId || !Number.isFinite(next)) return
    const current = Math.floor(Number(draftCustomer?.kraftrebornCredits) || 0)
    if (
      next < current &&
      !confirm(`Change balance from ₹${current} to ₹${next}? The client will have less redeemable amount.`)
    ) {
      return
    }
    setAdding(true)
    try {
      const ok = await applyCredits(customerId, { absolute: next })
      if (ok) setAmount("")
    } finally {
      setAdding(false)
    }
  }

  const addCreditsFromSheet = async () => {
    if (!selected) return
    const delta = Math.max(0, Math.floor(Number(sheetAmount)))
    if (!Number.isFinite(delta) || delta <= 0) return
    setAdding(true)
    try {
      await applyCredits(selected.id, { delta }, true)
    } finally {
      setAdding(false)
    }
  }

  const setCreditsFromSheet = async () => {
    if (!selected) return
    const next = Math.max(0, Math.floor(Number(sheetAmount)))
    if (!Number.isFinite(next)) return
    const current = Math.floor(Number(selected.kraftrebornCredits) || 0)
    if (
      next < current &&
      !confirm(`Change balance from ₹${current} to ₹${next}? The client will have less redeemable amount.`)
    ) {
      return
    }
    setAdding(true)
    try {
      await applyCredits(selected.id, { absolute: next }, true)
    } finally {
      setAdding(false)
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={<Coins className="h-6 w-6 text-primary" />}
        title="KR Credits"
        description="Added credits start locked. Unlock them once the service payment is cleared"
        search={
          <AdminSearchInput
            value={q}
            onChange={setQ}
            placeholder="Search brand name, trade name or email..."
          />
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={listFilter === "all" ? "default" : "outline"}
          className={listFilter === "all" ? "rounded-full bg-[#1B7339] hover:bg-[#145a2c]" : "rounded-full"}
          onClick={() => setListFilter("all")}
        >
          All
        </Button>
        <Button
          type="button"
          size="sm"
          variant={listFilter === "locked" ? "default" : "outline"}
          className={listFilter === "locked" ? "rounded-full bg-[#1B7339] hover:bg-[#145a2c]" : "rounded-full"}
          onClick={() => setListFilter("locked")}
        >
          Locked ({lockedCount})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={listFilter === "unlocked" ? "default" : "outline"}
          className={listFilter === "unlocked" ? "rounded-full bg-[#1B7339] hover:bg-[#145a2c]" : "rounded-full"}
          onClick={() => setListFilter("unlocked")}
        >
          Unlocked
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-auto rounded-full"
          disabled={exporting || loading || filtered.length === 0}
          onClick={() => void exportExcel()}
        >
          {exporting ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="mr-1.5 h-3.5 w-3.5" />
          )}
          Export Excel
        </Button>
        <Link
          href="/admin/kr-credits/claims"
          className="inline-flex items-center rounded-full border border-[#ebe9e4] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#1B7339] hover:bg-[#F7FBF7]"
        >
          Track KR claims →
        </Link>
        <Link
          href="/admin/kr-credits/unlock-requests"
          className="inline-flex items-center rounded-full border border-[#ebe9e4] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#1B7339] hover:bg-[#F7FBF7]"
        >
          KR Support / Unlock requests →
        </Link>
      </div>

      <Card className="glass border-border/50">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            {creditMode === "add" ? <Plus className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
            {creditMode === "add" ? "Give extra KR amount" : "Change KR balance"}
          </CardTitle>
          <CardDescription>
            {creditMode === "add"
              ? "Add redeemable balance for the KraftReborn shop"
              : "Set the client’s exact redeemable balance (increase or decrease)"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={creditMode === "add" ? "default" : "outline"}
              className={creditMode === "add" ? "rounded-full bg-[#1B7339] hover:bg-[#145a2c]" : "rounded-full"}
              onClick={() => {
                setCreditMode("add")
                setAmount("")
              }}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add credits
            </Button>
            <Button
              type="button"
              variant={creditMode === "set" ? "default" : "outline"}
              className={creditMode === "set" ? "rounded-full bg-[#1B7339] hover:bg-[#145a2c]" : "rounded-full"}
              onClick={() => {
                setCreditMode("set")
                setAmount(
                  draftCustomer ? String(Math.floor(Number(draftCustomer.kraftrebornCredits) || 0)) : "",
                )
              }}
            >
              <Pencil className="mr-1.5 h-3.5 w-3.5" />
              Set balance
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Customer</Label>
              <CustomerSearchSelect
                customers={customers}
                value={customerId}
                onChange={(id) => {
                  setCustomerId(id)
                  if (creditMode === "set") {
                    const row = customers.find((c) => c.id === id)
                    setAmount(row ? String(Math.floor(Number(row.kraftrebornCredits) || 0)) : "")
                  }
                }}
              />
              {draftCustomer && (
                <p className="pt-1 text-[11px] text-muted-foreground">
                  Current balance: ₹{Math.floor(Number(draftCustomer.kraftrebornCredits) || 0)}
                </p>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                {creditMode === "add" ? "Amount to add (₹)" : "New balance (₹)"}
              </Label>
              <Input
                type="number"
                min={0}
                step={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={creditMode === "add" ? "e.g. 500" : "e.g. 24950"}
              />
              {creditMode === "set" && draftCustomer && amount !== "" ? (
                <p className="pt-1 text-[11px] text-muted-foreground">
                  {(() => {
                    const current = Math.floor(Number(draftCustomer.kraftrebornCredits) || 0)
                    const next = Math.max(0, Math.floor(Number(amount) || 0))
                    const diff = next - current
                    if (diff === 0) return "No change from current balance"
                    if (diff > 0) return `Increases by ₹${diff}`
                    return `Decreases by ₹${Math.abs(diff)}`
                  })()}
                </p>
              ) : null}
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Adding credits locks the client&apos;s full balance until you unlock it.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={creditMode === "add" ? addCredits : setCredits}
              disabled={adding || !amount || !customerId}
              className="rounded-lg bg-[#1B7339] hover:bg-[#145a2c]"
            >
              {adding ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : creditMode === "add" ? (
                <Plus className="mr-2 h-4 w-4" />
              ) : (
                <Pencil className="mr-2 h-4 w-4" />
              )}
              {creditMode === "add" ? "Add credits" : "Set balance"}
            </Button>
            <Button variant="outline" onClick={load} disabled={loading} className="rounded-lg">
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </CardContent>
      </Card>

      <AdminListCard
        title="Client balances"
        description="Click any row to open sheet"
        count={filtered.length}
        loading={loading}
        isEmpty={filtered.length === 0}
        emptyMessage="No clients found."
      >
        {filtered.map((row) => (
          <AdminListRow key={row.id} onClick={() => setSelected(row)}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold text-foreground">{row.companyName}</p>
                  {row.tradeName ? <p className="truncate text-xs text-muted-foreground">{row.tradeName}</p> : null}
                  <Badge variant="outline" className="bg-muted/30">
                    {row.id}
                  </Badge>
                  {row.krCreditsLocked ? (
                    <Badge className="bg-[#FFF4E5] text-[#C2410C] hover:bg-[#FFF4E5]">
                      Locked
                    </Badge>
                  ) : (
                    <Badge className="bg-[#E8F6EC] text-[#1B7339] hover:bg-[#E8F6EC]">
                      Unlocked
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{row.email}</p>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="text-lg font-bold text-foreground">
                    ₹{Math.floor(Number(row.kraftrebornCredits) || 0)}
                  </p>
                  <p className="text-xs text-muted-foreground">KR balance</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-full"
                  disabled={lockingId === row.id}
                  onClick={(e) => {
                    e.stopPropagation()
                    void setLock(row, !row.krCreditsLocked)
                  }}
                >
                  {lockingId === row.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : row.krCreditsLocked ? (
                    <>
                      <LockOpen className="mr-1 h-3.5 w-3.5" />
                      Unlock
                    </>
                  ) : (
                    <>
                      <Lock className="mr-1 h-3.5 w-3.5" />
                      Lock
                    </>
                  )}
                </Button>
              </div>
            </div>
          </AdminListRow>
        ))}
      </AdminListCard>

      <AdminDetailSheet
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) {
            setSelected(null)
            setSheetAmount("")
            setSheetMode("add")
          }
        }}
        title={selected ? `${selected.companyName}` : ""}
        description={selected ? `${selected.id} · client sheet` : undefined}
      >
        {selected && (
          <>
            <AdminSheetSection title="Client">
              <AdminSheetField label="Company" value={selected.companyName} />
              <AdminSheetField label="Customer ID" value={selected.id} />
              <AdminSheetField label="Email" value={selected.email} />
              <AdminSheetField
                label="KR balance (₹)"
                value={
                  <span className="text-lg font-bold text-[#1B7339]">
                    ₹{Math.floor(Number(selected.kraftrebornCredits) || 0)}
                  </span>
                }
              />
              <AdminSheetField
                label="Redemption"
                value={
                  selected.krCreditsLocked ? (
                    <Badge className="bg-[#FFF4E5] text-[#C2410C] hover:bg-[#FFF4E5]">
                      Locked — payment pending
                    </Badge>
                  ) : (
                    <Badge className="bg-[#E8F6EC] text-[#1B7339] hover:bg-[#E8F6EC]">Unlocked</Badge>
                  )
                }
              />
            </AdminSheetSection>

            <KrClaimPanel
              customerId={selected.id}
              balance={Math.floor(Number(selected.kraftrebornCredits) || 0)}
              locked={Boolean(selected.krCreditsLocked)}
            />

            <AdminSheetSection title="Lock / unlock KR credits">
              <p className="mb-3 text-[12px] text-muted-foreground">
                Locking keeps the balance visible but blocks shop redemption until payment is cleared.
              </p>
              <Button
                type="button"
                className={
                  selected.krCreditsLocked
                    ? "w-full rounded-lg bg-[#1B7339] hover:bg-[#145a2c]"
                    : "w-full rounded-lg"
                }
                variant={selected.krCreditsLocked ? "default" : "outline"}
                disabled={lockingId === selected.id}
                onClick={() => void setLock(selected, !selected.krCreditsLocked)}
              >
                {lockingId === selected.id ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : selected.krCreditsLocked ? (
                  <LockOpen className="mr-2 h-4 w-4" />
                ) : (
                  <Lock className="mr-2 h-4 w-4" />
                )}
                {selected.krCreditsLocked ? "Unlock KR credits" : "Lock KR credits"}
              </Button>
            </AdminSheetSection>

            <AdminSheetSection title="Update KR balance">
              <div className="flex flex-wrap gap-2 pb-2">
                <Button
                  type="button"
                  size="sm"
                  variant={sheetMode === "add" ? "default" : "outline"}
                  className={sheetMode === "add" ? "rounded-full bg-[#1B7339] hover:bg-[#145a2c]" : "rounded-full"}
                  onClick={() => {
                    setSheetMode("add")
                    setSheetAmount("")
                  }}
                >
                  Add
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={sheetMode === "set" ? "default" : "outline"}
                  className={sheetMode === "set" ? "rounded-full bg-[#1B7339] hover:bg-[#145a2c]" : "rounded-full"}
                  onClick={() => {
                    setSheetMode("set")
                    setSheetAmount(String(Math.floor(Number(selected.kraftrebornCredits) || 0)))
                  }}
                >
                  Set balance
                </Button>
              </div>
              <div className="flex gap-2">
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={sheetAmount}
                  onChange={(e) => setSheetAmount(e.target.value)}
                  placeholder={sheetMode === "add" ? "Amount to add (₹)" : "New balance (₹)"}
                />
                <Button
                  onClick={sheetMode === "add" ? addCreditsFromSheet : setCreditsFromSheet}
                  disabled={adding || !sheetAmount}
                  className="shrink-0 rounded-lg bg-[#1B7339] hover:bg-[#145a2c]"
                >
                  {adding ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : sheetMode === "add" ? (
                    "Add"
                  ) : (
                    "Set"
                  )}
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {sheetMode === "add"
                  ? "Adding credits locks the client's full balance until you unlock it. Client receives an email."
                  : "Increasing the balance locks it until you unlock it, and emails the client. Decreasing does neither."}
              </p>
            </AdminSheetSection>

            <Link
              href="/admin/customers"
              className="inline-flex text-[13px] font-semibold text-[#1B7339] hover:underline"
              onClick={() => setSelected(null)}
            >
              Open full customer sheet →
            </Link>
          </>
        )}
      </AdminDetailSheet>
    </div>
  )
}
