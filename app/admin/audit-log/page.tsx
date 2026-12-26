"use client"

import { Fragment, useCallback, useEffect, useRef, useState } from "react"
import { ChevronDown, ChevronRight, History, Loader2, RefreshCw } from "lucide-react"
import { AdminPageHeader, AdminSearchInput } from "@/components/admin/admin-list-card"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { AUDIT_ACTIONS, type AuditRow } from "@/lib/audit-log-types"

type Payload = {
  rows: AuditRow[]
  total: number
  take: number
  actors: { email: string; name: string }[]
  areas: string[]
}

const TONE: Record<string, string> = {
  create: "bg-[#E8F5E9] text-[#1B7339]",
  update: "bg-blue-50 text-blue-700",
  delete: "bg-red-50 text-red-700",
  send: "bg-violet-50 text-violet-700",
  security: "bg-amber-50 text-amber-800",
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })

/** "contractEndDate" → "Contract end date" */
const fieldName = (key: string) => {
  const s = key.replace(/[._-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const show = (v: unknown) => {
  if (v == null || v === "") return "—"
  if (typeof v === "boolean") return v ? "Yes" : "No"
  return String(v).replace(/^(\d{4}-\d{2}-\d{2})T00:00:00(\.0+)?(Z|\+00:00)?$/, "$1")
}

function Details({ row }: { row: AuditRow }) {
  const details = Object.entries(row.details || {})
  const multi = row.changes.some((c) => c.record)
  return (
    <div className="space-y-3 bg-[#f5f5f7] px-4 py-3 text-[13px]">
      {row.changes.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left">
            <thead>
              <tr className="text-[12px] text-[#6e6e73]">
                {multi && <th className="py-1 pr-4 font-medium">Record</th>}
                <th className="py-1 pr-4 font-medium">Field</th>
                <th className="py-1 pr-4 font-medium">Before</th>
                <th className="py-1 font-medium">After</th>
              </tr>
            </thead>
            <tbody>
              {row.changes.map((c, i) => (
                <tr key={i} className="align-top">
                  {multi && <td className="py-1 pr-4">{c.record}</td>}
                  <td className="py-1 pr-4 font-medium">{fieldName(c.field)}</td>
                  <td className="max-w-[320px] break-words py-1 pr-4 text-[#6e6e73]">{show(c.from)}</td>
                  <td className="max-w-[320px] break-words py-1">{show(c.to)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {details.length > 0 && (
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr]">
          {details.map(([k, v]) => (
            <Fragment key={k}>
              <dt className="text-[#6e6e73]">{fieldName(k)}</dt>
              <dd className="break-words">{show(v)}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      <p className="break-words text-[12px] text-[#6e6e73]">
        {[row.actorEmail, row.ip && `IP ${row.ip}`, row.userAgent].filter(Boolean).join(" · ")}
      </p>
    </div>
  )
}

export default function AdminAuditLogPage() {
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [actor, setActor] = useState("all")
  const [area, setArea] = useState("all")
  const [action, setAction] = useState("all")
  const [q, setQ] = useState("")
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [open, setOpen] = useState<string | null>(null)
  const latest = useRef(0)

  const load = useCallback(async () => {
    const mine = ++latest.current
    setLoading(true)
    setError("")
    try {
      const params = new URLSearchParams({ from, to, actor, area, action, q, offset: String(offset) })
      const res = await fetch(`/api/admin/audit-log?${params}`, { credentials: "include" })
      const json = await res.json().catch(() => null)
      if (mine !== latest.current) return
      if (json?.success) setData(json)
      else setError(json?.error || "Could not load the audit log")
    } catch {
      if (mine === latest.current) setError("Could not load the audit log")
    } finally {
      if (mine === latest.current) setLoading(false)
    }
  }, [from, to, actor, area, action, q, offset])

  useEffect(() => {
    const t = window.setTimeout(load, 250)
    return () => window.clearTimeout(t)
  }, [load])

  const filter = (set: (v: string) => void) => (v: string) => {
    setOffset(0)
    setOpen(null)
    set(v)
  }

  const take = data?.take || 50
  const total = data?.total || 0
  const selects = [
    {
      label: "Admin",
      value: actor,
      set: setActor,
      options: (data?.actors || []).map((a) => [a.email, a.name || a.email] as const),
    },
    { label: "Section", value: area, set: setArea, options: (data?.areas || []).map((a) => [a, a] as const) },
    { label: "Action", value: action, set: setAction, options: Object.entries(AUDIT_ACTIONS) },
  ]

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={<History />}
        title="Audit Log"
        description="Who changed what in the admin panel, and when. Only super admins can see this page."
        search={
          <AdminSearchInput value={q} onChange={filter(setQ)} placeholder="Search customer, ID, admin or value" />
        }
        actions={
          <Button variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      <Card className="py-4">
        <CardContent className="grid gap-3 px-4 sm:grid-cols-2 xl:grid-cols-5">
          <label className="space-y-1 text-xs font-medium text-[#6e6e73]">
            From
            <Input type="date" value={from} max={to || undefined} onChange={(e) => filter(setFrom)(e.target.value)} />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#6e6e73]">
            To
            <Input type="date" value={to} min={from || undefined} onChange={(e) => filter(setTo)(e.target.value)} />
          </label>
          {selects.map((s) => (
            <div key={s.label} className="space-y-1 text-xs font-medium text-[#6e6e73]">
              <span>{s.label}</span>
              <Select value={s.value} onValueChange={filter(s.set)}>
                <SelectTrigger className="w-full" aria-label={s.label}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  {s.options.map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="gap-0 overflow-hidden py-0">
        {error ? (
          <div className="space-y-3 py-12 text-center text-[14px]">
            <p>{error}</p>
            <Button variant="outline" onClick={load}>
              Try again
            </Button>
          </div>
        ) : !data ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-5 w-5 animate-spin text-[#86868b]" />
          </div>
        ) : data.rows.length === 0 ? (
          <p className="py-12 text-center text-[14px] text-[#6e6e73]">
            {q || from || to || actor !== "all" || area !== "all" || action !== "all"
              ? "Nothing matches these filters."
              : "Nothing recorded yet. New admin activity will show here."}
          </p>
        ) : (
          <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}>
            <table className="w-full min-w-[820px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-black/10 text-[12px] text-[#6e6e73]">
                  <th className="w-9" />
                  <th className="px-3 py-2.5 font-medium">Time (IST)</th>
                  <th className="px-3 py-2.5 font-medium">Admin</th>
                  <th className="px-3 py-2.5 font-medium">Action</th>
                  <th className="px-3 py-2.5 font-medium">Record</th>
                  <th className="px-3 py-2.5 font-medium">Section</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => {
                  const isOpen = open === row.id
                  const toggle = () => setOpen(isOpen ? null : row.id)
                  return (
                    <Fragment key={row.id}>
                      <tr
                        onClick={toggle}
                        className="cursor-pointer border-b border-black/5 align-top hover:bg-[#f5f5f7]"
                      >
                        <td className="py-2.5 pl-3">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? "Hide" : "Show"} details: ${row.summary}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggle()
                            }}
                          >
                            {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{when(row.createdAt)}</td>
                        <td className="px-3 py-2.5">
                          <p className="font-medium">{row.actorName}</p>
                          <p className="text-[12px] text-[#6e6e73]">
                            {row.actorRole === "super_admin" ? "Super Admin" : row.actorRole ? "Admin" : "Not an admin"}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[12px] font-medium ${TONE[row.action] || "bg-slate-100 text-slate-700"}`}
                          >
                            {AUDIT_ACTIONS[row.action] || row.action}
                          </span>
                          {row.outcome !== "success" && (
                            <span className="ml-1.5 rounded-md bg-red-50 px-1.5 py-0.5 text-[12px] font-medium text-red-700">
                              {row.outcome === "denied" ? "Not allowed" : "Failed"}
                            </span>
                          )}
                          <p className="mt-1">{row.summary}</p>
                        </td>
                        <td className="max-w-[280px] break-words px-3 py-2.5">
                          {row.recordLabel || row.recordId || "—"}
                          {row.recordLabel && row.recordId && (
                            <p className="text-[12px] text-[#6e6e73]">{row.recordId}</p>
                          )}
                        </td>
                        <td className="px-3 py-2.5">{row.area}</td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={6} className="p-0">
                            <Details row={row} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {total > 0 && !error && (
          <div className="flex items-center justify-between gap-3 px-4 py-3 text-[13px] text-[#6e6e73]">
            <span>
              {offset + 1}–{Math.min(offset + take, total)} of {total}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!offset || loading}
                onClick={() => setOffset(Math.max(0, offset - take))}
              >
                Newer
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={offset + take >= total || loading}
                onClick={() => setOffset(offset + take)}
              >
                Older
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
