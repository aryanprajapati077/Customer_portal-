"use client"

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { useParams } from "next/navigation"
import {
  Award,
  Building2,
  CalendarClock,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderLock,
  Gift,
  IndianRupee,
  Loader2,
  MapPin,
  Package,
  Pencil,
  Phone,
  Printer,
  RefreshCw,
  Scale,
  Users,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { AdminEmptyState } from "@/components/admin/admin-ui"
import { SERVICE_STATUS, normalizeServiceStatus } from "@/lib/service-status"
import { orderStatusColor, orderStatusLabel } from "@/lib/shop-constants"
import { cn } from "@/lib/utils"
import type { CustomerProfile } from "@/lib/customer-profile"

const TZ = "Asia/Kolkata"

function fmtDate(v?: string | null) {
  if (!v) return "—"
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: TZ })
}

function fmtKg(n: number) {
  return `${Math.round(n * 1000) / 1000} kg`
}

function fmtInr(n: number | null | undefined) {
  if (n == null) return "—"
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
}

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function daysUntil(v?: string | null) {
  if (!v) return null
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return null
  return Math.ceil((d.getTime() - Date.now()) / 86_400_000)
}

function Section({
  title,
  icon,
  count,
  action,
  children,
  className,
}: {
  title: string
  icon: ReactNode
  count?: number
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        "rounded-[18px] bg-white p-5 shadow-[0_0.5px_1px_rgba(0,0,0,0.04),0_2px_12px_rgba(0,0,0,0.04)] print:break-inside-avoid print:shadow-none print:ring-1 print:ring-[#e5e5e5]",
        className,
      )}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-[#1d1d1f] [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-[#1B7339]">
          {icon}
          {title}
          {count != null ? <span className="text-[13px] font-normal text-[#86868b]">({count})</span> : null}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-[#86868b]">{label}</dt>
      <dd className="mt-0.5 break-words text-[14px] text-[#1d1d1f]">{value || "—"}</dd>
    </div>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className="rounded-[16px] bg-white p-4 shadow-[0_0.5px_1px_rgba(0,0,0,0.04),0_2px_12px_rgba(0,0,0,0.04)] print:shadow-none print:ring-1 print:ring-[#e5e5e5]">
      <p className="text-[12px] font-medium text-[#6e6e73]">{label}</p>
      <p className={cn("mt-1 text-[22px] font-semibold tracking-[-0.02em] text-[#1d1d1f]", tone)}>{value}</p>
      {sub ? <div className="mt-1 text-[12px] text-[#6e6e73]">{sub}</div> : null}
    </div>
  )
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-[#ebe9e4] text-[11px] uppercase tracking-wide text-[#86868b]">
            {head.map((h) => (
              <th key={h} className="px-2 py-2 font-medium first:pl-0">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#f2f1ee]">{children}</tbody>
      </table>
    </div>
  )
}

const td = "px-2 py-2.5 align-top first:pl-0"

function buildSummary(p: CustomerProfile) {
  const c = p.customer
  const k = p.kiosks
  const kr = p.kraftreborn
  const types = [
    k.basic && `${k.basic} Basic`,
    k.advance && `${k.advance} Advance`,
    k.panVendor && `${k.panVendor} Pan Vendor`,
    k.wallMount && `${k.wallMount} Wall Mount`,
  ].filter(Boolean)
  const status = SERVICE_STATUS[normalizeServiceStatus(c.serviceStatus)].label
  const lines = [
    `${c.companyName} (${c.id})${c.city ? ` — ${c.city}${c.state ? `, ${c.state}` : ""}` : ""}`,
    `Service: ${status} · Installed ${fmtDate(c.serviceStartDate)} · Contract till ${fmtDate(c.contractEndDate)}`,
    `Kiosks: ${k.total}${types.length ? ` (${types.join(", ")})` : ""}`,
    `Service amount: ${fmtInr(c.serviceAmount)}${c.serviceAmountNote ? ` (${c.serviceAmountNote})` : ""}`,
    `Collected: ${fmtKg(p.collections.totalKg)} total · ${fmtKg(p.collections.last90Kg)} in last 90 days · last on ${fmtDate(p.collections.lastDate)}`,
    `Kraftreborn: balance ${fmtInr(kr.balance)}${kr.locked ? " (locked)" : ""} · ${kr.claimsDone} claim(s) done ${fmtInr(kr.claimedAmount)} · ${kr.claimsPending} pending ${fmtInr(kr.pendingAmount)}`,
  ]
  const poc = p.pocs[0]
  if (poc) lines.push(`POC: ${[poc.name, poc.designation, poc.number, poc.email].filter(Boolean).join(" · ")}`)
  if (p.sameCity.length) lines.push(`Other Buffindia locations in ${c.city}: ${p.sameCity.length}`)
  return lines.join("\n")
}

export default function CustomerProfilePage() {
  const params = useParams<{ id: string }>()
  const id = decodeURIComponent(String(params?.id || ""))
  const [profile, setProfile] = useState<CustomerProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [cityQ, setCityQ] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/customers/${encodeURIComponent(id)}/profile`, { cache: "no-store" })
      const data = await res.json()
      if (!res.ok || !data.success) throw new Error(data.error || "Could not load customer")
      setProfile(data.profile)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load customer")
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    if (id) load()
  }, [id, load])

  useEffect(() => {
    if (profile) document.title = `${profile.customer.companyName} · Customer Profile`
  }, [profile])

  const sameCity = useMemo(() => {
    const list = profile?.sameCity ?? []
    const q = cityQ.trim().toLowerCase()
    if (!q) return list
    return list.filter((l) => [l.companyName, l.id, l.tradeName, l.address].join(" ").toLowerCase().includes(q))
  }, [profile, cityQ])

  if (loading && !profile) {
    return (
      <div className="flex items-center justify-center py-32 text-[#86868b]">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading customer profile…
      </div>
    )
  }
  if (error || !profile) {
    return (
      <AdminEmptyState
        title="Customer profile unavailable"
        description={error || "Customer not found"}
        action={
          <Button variant="outline" className="rounded-full" onClick={load}>
            Try again
          </Button>
        }
      />
    )
  }

  const c = profile.customer
  const k = profile.kiosks
  const kr = profile.kraftreborn
  const st = SERVICE_STATUS[normalizeServiceStatus(c.serviceStatus)]
  const renewIn = daysUntil(c.contractEndDate)
  const mapUrl =
    c.latitude != null && c.longitude != null
      ? `https://www.google.com/maps?q=${c.latitude},${c.longitude}`
      : c.address
        ? `https://www.google.com/maps/search/${encodeURIComponent([c.address, c.city].filter(Boolean).join(", "))}`
        : null
  const vaultByFolder = new Map<string, NonNullable<CustomerProfile["documents"]["vault"]>>()
  for (const f of profile.documents.vault ?? []) {
    const label = f.fy ? `${f.fy} / ${f.folder}` : f.folder
    const list = vaultByFolder.get(label) ?? []
    list.push(f)
    vaultByFolder.set(label, list)
  }
  const docCount =
    (profile.documents.vault?.length ?? 0) + profile.documents.certificates.length + profile.documents.reports.length

  const copySummary = async () => {
    await navigator.clipboard.writeText(buildSummary(profile))
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-[20px] bg-gradient-to-br from-[#f3faf4] to-white p-5 shadow-[0_0.5px_1px_rgba(0,0,0,0.04),0_2px_12px_rgba(0,0,0,0.04)] sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          {c.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.logoUrl} alt="" className="h-16 w-16 shrink-0 rounded-2xl border border-[#ebe9e4] bg-white object-contain p-1.5" />
          ) : (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-[#dce8dc] bg-white text-2xl font-bold text-[#1b7339]">
              {c.companyName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="admin-eyebrow">Customer profile</p>
            <h1 className="admin-page-title">{c.companyName}</h1>
            <p className="mt-1 text-[13px] text-[#6e6e73]">
              <span className="font-semibold text-[#1b7339]">{c.id}</span>
              {c.tradeName ? ` · ${c.tradeName}` : ""}
              {c.city ? ` · ${c.city}${c.state ? `, ${c.state}` : ""}` : ""}
              {c.industry ? ` · ${c.industry}` : ""}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Badge className={cn("border-0", st.badgeClass)}>{st.label}</Badge>
              {c.status ? <Badge variant="outline">{c.status}</Badge> : null}
              {c.isGroup ? <Badge variant="outline">Group client</Badge> : null}
              {c.parent ? (
                <a href={`/admin/customers/${encodeURIComponent(c.parent.id)}/profile`} target="_blank" rel="noreferrer">
                  <Badge variant="outline" className="hover:bg-[#f3faf4]">
                    Part of {c.parent.companyName} ↗
                  </Badge>
                </a>
              ) : null}
              {renewIn != null && renewIn <= 60 ? (
                <Badge className="border-0 bg-[#FFF3E0] text-[#EF6C00]">
                  {renewIn < 0 ? `Renewal overdue ${-renewIn}d` : `Renewal in ${renewIn}d`}
                </Badge>
              ) : null}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="outline" size="sm" className="rounded-full" onClick={copySummary}>
            {copied ? <Check className="mr-1.5 h-3.5 w-3.5" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy summary"}
          </Button>
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => window.print()}>
            <Printer className="mr-1.5 h-3.5 w-3.5" /> Print
          </Button>
          {profile.documents.vault ? (
            <Button asChild size="sm" className="rounded-full bg-[#1B7339] hover:bg-[#145a2c]">
              <a href={`/admin/vault?customer=${encodeURIComponent(c.id)}`} target="_blank" rel="noreferrer">
                <FolderLock className="mr-1.5 h-3.5 w-3.5" /> Open vault
              </a>
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" className="rounded-full" onClick={load} disabled={loading}>
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </Button>
        </div>
      </div>

      {/* Key numbers */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Kiosks installed"
          value={k.total}
          sub={
            [
              k.basic && `${k.basic} Basic`,
              k.advance && `${k.advance} Advance`,
              k.panVendor && `${k.panVendor} Pan Vendor`,
              k.wallMount && `${k.wallMount} Wall Mount`,
            ]
              .filter(Boolean)
              .join(" · ") || "Type not recorded"
          }
        />
        <ServiceAmountStat profile={profile} onSaved={(next) => setProfile(next)} />
        <Stat
          label="Total collected"
          value={fmtKg(profile.collections.totalKg)}
          sub={`${fmtKg(profile.collections.last90Kg)} in last 90 days`}
        />
        <Stat
          label="KR credits balance"
          value={fmtInr(kr.balance)}
          tone={kr.locked ? "text-[#C62828]" : undefined}
          sub={kr.locked ? `Locked${kr.lockedReason ? ` — ${kr.lockedReason}` : ""}` : "Available to redeem"}
        />
        <Stat
          label="Kraftreborn claims"
          value={
            <span>
              {kr.claimsDone} <span className="text-[14px] font-normal text-[#6e6e73]">done</span> · {kr.claimsPending}{" "}
              <span className="text-[14px] font-normal text-[#6e6e73]">pending</span>
            </span>
          }
          sub={`${fmtInr(kr.claimedAmount)} claimed · ${fmtInr(kr.pendingAmount)} pending`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Service & contact */}
        <Section title="Service details" icon={<CalendarClock />} className="lg:col-span-2">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            <Field label="Installation date" value={fmtDate(c.serviceStartDate)} />
            <Field
              label="Contract end"
              value={
                <>
                  {fmtDate(c.contractEndDate)}
                  {renewIn != null ? (
                    <span className="ml-1 text-[12px] text-[#86868b]">
                      ({renewIn < 0 ? `${-renewIn}d overdue` : `${renewIn}d left`})
                    </span>
                  ) : null}
                </>
              }
            />
            <Field label="Collection frequency" value={c.collectionFrequency} />
            <Field label="Last collection" value={fmtDate(profile.collections.lastDate)} />
            <Field label="Collections done" value={profile.collections.completedCount} />
            <Field label="Pending / scheduled" value={profile.collections.pendingCount} />
            <Field label="LSU" value={c.lsuName} />
            <Field label="Technician" value={c.lsuTechnicianName} />
            <Field label="Operations incharge" value={c.operationsIncharge} />
            <Field label="GSTIN" value={c.gstin} />
            <Field label="Login email" value={c.email} />
            <Field label="Phone" value={c.phone} />
            <div className="col-span-2 sm:col-span-3">
              <Field
                label="Address"
                value={
                  c.address || c.city ? (
                    <span>
                      {[c.address, c.city, c.state].filter(Boolean).join(", ")}
                      {mapUrl ? (
                        <a href={mapUrl} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 text-[12px] font-medium text-[#1B7339] hover:underline print:hidden">
                          <MapPin className="h-3 w-3" /> Map
                        </a>
                      ) : null}
                    </span>
                  ) : null
                }
              />
            </div>
            {c.notes ? (
              <div className="col-span-2 sm:col-span-3">
                <Field label="Notes" value={<span className="whitespace-pre-wrap">{c.notes}</span>} />
              </div>
            ) : null}
          </dl>
        </Section>

        <Section title="Points of contact" icon={<Phone />} count={profile.pocs.length}>
          {profile.pocs.length ? (
            <ul className="space-y-3">
              {profile.pocs.map((p, i) => p && (
                <li key={i} className="rounded-xl bg-[#f7f7f5] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[14px] font-medium text-[#1d1d1f]">{p.name || "—"}</p>
                    <span className="text-[11px] text-[#86868b]">
                      {p.role}
                      {p.status === "Inactive" ? " · Inactive" : ""}
                    </span>
                  </div>
                  {p.designation ? <p className="text-[12px] text-[#6e6e73]">{p.designation}</p> : null}
                  <div className="mt-1 flex flex-wrap gap-x-3 text-[12px]">
                    {p.number ? <a href={`tel:${p.number}`} className="text-[#1B7339] hover:underline">{p.number}</a> : null}
                    {p.email ? <a href={`mailto:${p.email}`} className="break-all text-[#1B7339] hover:underline">{p.email}</a> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-[#86868b]">No POCs recorded.</p>
          )}
        </Section>
      </div>

      {/* Collections */}
      <Section title="Last 5 collections" icon={<Scale />}>
        {profile.collections.last5.length ? (
          <Table head={["Date", ...(c.isGroup ? ["Location"] : []), "Weight", "Status", "Collected by", "Notes"]}>
            {profile.collections.last5.map((r) => (
              <tr key={r.id}>
                <td className={td}>{fmtDate(r.date)}</td>
                {c.isGroup ? <td className={td}>{r.companyName}</td> : null}
                <td className={cn(td, "font-medium")}>{fmtKg(r.weight)}</td>
                <td className={td}>
                  <Badge
                    variant="outline"
                    className={
                      r.status.toLowerCase() === "completed"
                        ? "border-[#c8e6d4] bg-[#e8f5e9] text-[#1b7339]"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-700"
                    }
                  >
                    {r.status}
                  </Badge>
                </td>
                <td className={td}>{r.collectorName || "—"}</td>
                <td className={cn(td, "max-w-[260px] text-[#6e6e73]")}>{r.notes || r.location || "—"}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-[13px] text-[#86868b]">No collections recorded yet.</p>
        )}
      </Section>

      {/* Kraftreborn */}
      <Section title="Kraftreborn claims" icon={<Gift />} count={kr.claims.length}>
        {kr.claims.length ? (
          <Table head={["Order", "Date", "Items", "Amount", "Status"]}>
            {kr.claims.map((o) => (
              <tr key={o.id}>
                <td className={cn(td, "font-medium")}>{o.orderNumber}</td>
                <td className={td}>{fmtDate(o.createdAt)}</td>
                <td className={cn(td, "max-w-[320px] text-[#6e6e73]")}>
                  {o.items.map((i) => `${i.name} × ${i.qty}`).join(", ") || "—"}
                </td>
                <td className={td}>{fmtInr(o.amount)}</td>
                <td className={td}>
                  <Badge variant="outline" className={orderStatusColor(o.status)}>
                    {orderStatusLabel(o.status)}
                  </Badge>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-[13px] text-[#86868b]">No Kraftreborn claims yet. Balance available: {fmtInr(kr.balance)}.</p>
        )}
      </Section>

      {profile.quotations.length ? (
        <Section title="Quotations (matched by GSTIN)" icon={<IndianRupee />} count={profile.quotations.length}>
          <Table head={["PI No.", "Date", "Kiosk type", "Grand total", "Status"]}>
            {profile.quotations.map((q) => (
              <tr key={q.id}>
                <td className={cn(td, "font-medium")}>{q.piNo}</td>
                <td className={td}>{fmtDate(q.createdAt)}</td>
                <td className={td}>{q.kioskType || "—"}</td>
                <td className={td}>{fmtInr(q.grandTotal)}</td>
                <td className={td}>{q.status || "—"}</td>
              </tr>
            ))}
          </Table>
        </Section>
      ) : null}

      {profile.groupLocations.length ? (
        <Section
          title={c.isGroup ? "Group locations" : `Other locations of ${c.parent?.companyName ?? "this group"}`}
          icon={<Building2 />}
          count={profile.groupLocations.length}
        >
          <Table head={["Location", "City", "Kiosks", "Installed", "Service", ""]}>
            {profile.groupLocations.map((l) => (
              <tr key={l.id} className={l.id === c.id ? "bg-[#f3faf4]" : undefined}>
                <td className={cn(td, "font-medium")}>
                  {l.companyName} <span className="text-[11px] text-[#86868b]">{l.id}</span>
                </td>
                <td className={td}>{[l.city, l.state].filter(Boolean).join(", ") || "—"}</td>
                <td className={td}>{l.kiosks}</td>
                <td className={td}>{fmtDate(l.installed)}</td>
                <td className={td}>{SERVICE_STATUS[normalizeServiceStatus(l.serviceStatus)].label}</td>
                <td className={cn(td, "text-right print:hidden")}>
                  <ProfileLink id={l.id} />
                </td>
              </tr>
            ))}
          </Table>
        </Section>
      ) : null}

      {/* Same city reference */}
      <Section
        title={c.city ? `Other locations in ${c.city}` : "Other locations in this city"}
        icon={<Users />}
        count={profile.sameCity.length}
        action={
          profile.sameCity.length > 8 ? (
            <Input
              value={cityQ}
              onChange={(e) => setCityQ(e.target.value)}
              placeholder="Filter…"
              className="h-8 w-44 rounded-full text-[13px] print:hidden"
            />
          ) : null
        }
      >
        {!c.city ? (
          <p className="text-[13px] text-[#86868b]">City is not set for this customer.</p>
        ) : sameCity.length ? (
          <div className="max-h-[420px] overflow-y-auto print:max-h-none">
            <Table head={["Customer", "Address", "Kiosks", "Installed", "Collected", "Service", "POC", ""]}>
              {sameCity.map((l) => (
                <tr key={l.id}>
                  <td className={cn(td, "font-medium")}>
                    {l.companyName}
                    <span className="block text-[11px] font-normal text-[#86868b]">{l.id}</span>
                  </td>
                  <td className={cn(td, "max-w-[220px] text-[#6e6e73]")}>{l.address || "—"}</td>
                  <td className={td}>{l.kiosks}</td>
                  <td className={td}>{fmtDate(l.installed)}</td>
                  <td className={td}>{fmtKg(l.totalKg)}</td>
                  <td className={td}>{SERVICE_STATUS[normalizeServiceStatus(l.serviceStatus)].label}</td>
                  <td className={cn(td, "text-[#6e6e73]")}>
                    {l.poc || "—"}
                    {l.pocNumber ? <span className="block text-[11px]">{l.pocNumber}</span> : null}
                  </td>
                  <td className={cn(td, "text-right print:hidden")}>
                    <ProfileLink id={l.id} />
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        ) : (
          <p className="text-[13px] text-[#86868b]">
            {profile.sameCity.length ? "No match for this filter." : `No other Buffindia customers in ${c.city} yet.`}
          </p>
        )}
      </Section>

      {/* Documents */}
      <Section
        title="Documents"
        icon={<FileText />}
        count={docCount}
        action={
          profile.documents.vault ? (
            <a
              href={`/admin/vault?customer=${encodeURIComponent(c.id)}`}
              target="_blank"
              rel="noreferrer"
              className="text-[12px] font-medium text-[#1B7339] hover:underline print:hidden"
            >
              Upload in vault ↗
            </a>
          ) : null
        }
      >
        <div className="space-y-5">
          {profile.documents.vault ? (
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[#6e6e73]">
                <FolderLock className="h-3.5 w-3.5" /> Vault files
              </p>
              {vaultByFolder.size ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {[...vaultByFolder.entries()].map(([folder, files]) => (
                    <div key={folder} className="rounded-xl bg-[#f7f7f5] p-3">
                      <p className="mb-1.5 text-[13px] font-semibold text-[#1d1d1f]">
                        {folder} <span className="font-normal text-[#86868b]">({files.length})</span>
                      </p>
                      <ul className="space-y-1">
                        {files.map((f) => (
                          <li key={f.id} className="flex items-center justify-between gap-2 text-[13px]">
                            <a
                              href={`/api/admin/vault/file/${f.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="min-w-0 truncate text-[#1B7339] hover:underline"
                              title={f.name}
                            >
                              {f.name}
                            </a>
                            <span className="shrink-0 text-[11px] text-[#86868b]">
                              {fmtSize(f.size)} · {fmtDate(f.createdAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-[#86868b]">No files in the vault yet.</p>
              )}
            </div>
          ) : null}

          <div className="grid gap-5 md:grid-cols-2">
            <DocList
              title="Certificates"
              icon={<Award className="h-3.5 w-3.5" />}
              items={profile.documents.certificates.map((d) => ({
                id: d.id,
                name: d.name,
                meta: [d.number, fmtDate(d.date)].filter(Boolean).join(" · "),
                href: docUrl(c.id, { kind: "certificate", certificateId: d.id }),
                downloadHref: docUrl(c.id, { kind: "certificate", certificateId: d.id, download: "1" }),
              }))}
            />
            <div>
              <DocList
                title="Reports"
                icon={<Package className="h-3.5 w-3.5" />}
                items={profile.documents.reports.map((d) => ({
                  id: d.id,
                  name: d.name,
                  meta: fmtDate(d.date),
                  href: docUrl(c.id, { kind: "report", reportId: d.id, format: "pdf" }),
                  downloadHref: docUrl(c.id, { kind: "report", reportId: d.id, format: "pdf", download: "1" }),
                  excelHref: docUrl(c.id, { kind: "report", reportId: d.id, format: "excel" }),
                  locationHref: c.isGroup ? docUrl(c.id, { kind: "report", reportId: d.id, format: "location" }) : undefined,
                }))}
              />
              <ReportForMonth customerId={c.id} isGroup={c.isGroup} />
            </div>
          </div>
        </div>
      </Section>

      <p className="text-center text-[11px] text-[#86868b]">
        Data as of {new Date(profile.generatedAt).toLocaleString("en-IN", { timeZone: TZ })}
      </p>
    </div>
  )
}

function ProfileLink({ id }: { id: string }) {
  return (
    <a
      href={`/admin/customers/${encodeURIComponent(id)}/profile`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-[12px] font-medium text-[#1B7339] hover:underline"
    >
      Profile <ExternalLink className="h-3 w-3" />
    </a>
  )
}

function docUrl(customerId: string, q: Record<string, string>) {
  return `/api/admin/customers/${encodeURIComponent(customerId)}/documents?${new URLSearchParams(q).toString()}`
}

type DocItem = {
  id: string
  name: string
  meta: string
  /** Opens the PDF in a new tab */
  href: string
  downloadHref?: string
  excelHref?: string
  locationHref?: string
}

const docAction =
  "rounded-full px-2 py-0.5 text-[11px] font-medium text-[#1B7339] hover:bg-[#eef7ef] print:hidden"

function DocList({ title, icon, items }: { title: string; icon: ReactNode; items: DocItem[] }) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[#6e6e73]">
        {icon} {title} <span className="font-normal normal-case">({items.length})</span>
      </p>
      {items.length ? (
        <ul className="max-h-[420px] divide-y divide-[#f2f1ee] overflow-y-auto pr-1 print:max-h-none">
          {items.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-1.5 text-[13px]">
              <a
                href={d.href}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 flex-1 truncate text-[#1d1d1f] hover:text-[#1B7339] hover:underline"
                title={`Open ${d.name}`}
              >
                {d.name}
              </a>
              <span className="shrink-0 text-[11px] text-[#86868b]">{d.meta}</span>
              <span className="flex shrink-0 items-center">
                <a href={d.href} target="_blank" rel="noreferrer" className={docAction} title="Open PDF">
                  PDF
                </a>
                {d.excelHref ? (
                  <a href={d.excelHref} className={docAction} title="Download Excel">
                    Excel
                  </a>
                ) : null}
                {d.locationHref ? (
                  <a href={d.locationHref} className={docAction} title="Download location-wise Excel">
                    Location
                  </a>
                ) : null}
                {d.downloadHref ? (
                  <a href={d.downloadHref} className={cn(docAction, "px-1.5")} title="Download PDF" aria-label="Download PDF">
                    <Download className="h-3.5 w-3.5" />
                  </a>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-[#86868b]">None yet.</p>
      )}
    </div>
  )
}

/** Any month's report on demand — the same cumulative report the monthly email sends. */
function ReportForMonth({ customerId, isGroup }: { customerId: string; isGroup: boolean }) {
  const now = new Date()
  const max = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
  const [month, setMonth] = useState(max)
  const valid = /^\d{4}-\d{2}$/.test(month) && month <= max
  const href = (format: string) => docUrl(customerId, { kind: "report", period: month, format })
  const btn =
    "inline-flex h-8 items-center rounded-full border border-[#dce8dc] bg-white px-3 text-[12px] font-medium text-[#1B7339] hover:bg-[#f3faf4] aria-disabled:pointer-events-none aria-disabled:opacity-40"
  return (
    <div className="mt-3 rounded-xl bg-[#f7fbf7] p-3 print:hidden">
      <p className="mb-2 text-[12px] font-semibold text-[#1d1d1f]">Get report for any month</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="month"
          value={month}
          max={max}
          onChange={(e) => setMonth(e.target.value)}
          className="h-8 w-[150px] bg-white text-[13px]"
          aria-label="Report month"
        />
        <a href={valid ? href("pdf") : undefined} target="_blank" rel="noreferrer" aria-disabled={!valid} className={btn}>
          <FileText className="mr-1 h-3.5 w-3.5" /> PDF
        </a>
        <a href={valid ? href("excel") : undefined} aria-disabled={!valid} className={btn}>
          Excel
        </a>
        {isGroup ? (
          <a href={valid ? href("location") : undefined} aria-disabled={!valid} className={btn}>
            Location-wise
          </a>
        ) : null}
      </div>
      <p className="mt-1.5 text-[11px] text-[#86868b]">Cumulative from installation to the end of the chosen month.</p>
    </div>
  )
}

function ServiceAmountStat({
  profile,
  onSaved,
}: {
  profile: CustomerProfile
  onSaved: (next: CustomerProfile) => void
}) {
  const c = profile.customer
  const [editing, setEditing] = useState(false)
  const [amount, setAmount] = useState(c.serviceAmount != null ? String(c.serviceAmount) : "")
  const [note, setNote] = useState(c.serviceAmountNote ?? "")
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const save = async () => {
    setSaving(true)
    setErr(null)
    try {
      const res = await fetch(`/api/admin/customers/${encodeURIComponent(c.id)}/profile`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serviceAmount: amount, serviceAmountNote: note }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) throw new Error(data.error || "Could not save")
      onSaved({ ...profile, customer: { ...c, serviceAmount: data.serviceAmount, serviceAmountNote: data.serviceAmountNote } })
      setEditing(false)
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save")
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <div className="space-y-2 rounded-[16px] bg-white p-4 shadow-[0_0.5px_1px_rgba(0,0,0,0.04),0_2px_12px_rgba(0,0,0,0.04)]">
        <p className="text-[12px] font-medium text-[#6e6e73]">Service amount (₹)</p>
        <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="e.g. 36000" className="h-8" autoFocus />
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note e.g. per year + GST" className="h-8 text-[12px]" />
        {err ? <p className="text-[11px] text-[#C62828]">{err}</p> : null}
        <div className="flex gap-1.5">
          <Button size="sm" className="h-7 rounded-full bg-[#1B7339] px-3 hover:bg-[#145a2c]" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 rounded-full px-2" onClick={() => setEditing(false)} disabled={saving}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="group relative">
      <Stat label="Service amount" value={fmtInr(c.serviceAmount)} sub={c.serviceAmountNote || (c.serviceAmount == null ? "Not set yet" : undefined)} />
      <button
        type="button"
        onClick={() => {
          setAmount(c.serviceAmount != null ? String(c.serviceAmount) : "")
          setNote(c.serviceAmountNote ?? "")
          setEditing(true)
        }}
        className="absolute right-3 top-3 rounded-full p-1.5 text-[#86868b] hover:bg-[#f3faf4] hover:text-[#1B7339] print:hidden"
        aria-label="Edit service amount"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
