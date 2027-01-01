"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import {
  ArrowLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderLock,
  FolderOpen,
  FolderPlus,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { AdminPageHeader, AdminSearchInput } from "@/components/admin/admin-list-card"
import { AdminEmptyState, AdminRefreshButton } from "@/components/admin/admin-ui"
import { getVaultJson } from "@/lib/vault-fetch"
import { groupMonthFolders, parseMonthFolder } from "@/lib/vault-months"
import { cn } from "@/lib/utils"
import { ONBOARDING_ID, ONBOARDING_LABEL } from "@/lib/vault-onboarding"

type VaultCustomer = {
  id: string
  companyName: string
  city: string | null
  isGroup: boolean | null
  fileCount: number
  lastUpload: string | null
}
type VaultYear = { fy: string; current: boolean; count: number }
type VaultFolder = { fy: string; name: string; isDefault: boolean; count: number }
type VaultFile = {
  id: string
  customerId: string
  fy: string
  folder: string
  name: string
  size: number
  contentType: string
  uploadedBy: string | null
  createdAt: string
}

const TZ = "Asia/Kolkata"
const fmtDate = (v?: string | null) =>
  v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: TZ }) : "—"
const fmtSize = (b: number) =>
  b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`

function fileIcon(type: string) {
  if (type.startsWith("image/")) return FileImage
  if (type.includes("sheet") || type.includes("excel") || type.includes("csv")) return FileSpreadsheet
  if (type.includes("pdf") || type.includes("word") || type.startsWith("text/")) return FileText
  return FileIcon
}

const card = "rounded-[18px] bg-white shadow-[0_0.5px_1px_rgba(0,0,0,0.04),0_2px_12px_rgba(0,0,0,0.04)]"

export default function VaultPage() {
  return (
    <Suspense fallback={null}>
      <Vault />
    </Suspense>
  )
}

function Vault() {
  const sp = useSearchParams()
  const router = useRouter()
  const customerId = sp.get("customer")
  const go = (next: { customer?: string | null; fy?: string | null; folder?: string | null }) => {
    const q = new URLSearchParams()
    if (next.customer) q.set("customer", next.customer)
    if (next.customer && next.fy) q.set("fy", next.fy)
    if (next.customer && next.fy && next.folder) q.set("folder", next.folder)
    const qs = q.toString()
    router.push(qs ? `/admin/vault?${qs}` : "/admin/vault")
  }
  return customerId ? (
    <CustomerVault
      customerId={customerId}
      fy={sp.get("fy")}
      folder={sp.get("folder")}
      go={(fy, folder) => go({ customer: customerId, fy, folder })}
      onBack={() => go({})}
    />
  ) : (
    <CustomerList onOpen={(id) => go({ customer: id })} />
  )
}

function CustomerList({ onOpen }: { onOpen: (id: string) => void }) {
  const [q, setQ] = useState("")
  const [rows, setRows] = useState<VaultCustomer[]>([])
  const [onboarding, setOnboarding] = useState<{ fileCount: number; lastUpload: string | null } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const latest = useRef(0)

  const load = useCallback(async (query: string) => {
    // Ignore answers to an older search that arrive late.
    const seq = ++latest.current
    setLoading(true)
    setError(null)
    try {
      const data = await getVaultJson(`/api/admin/vault?q=${encodeURIComponent(query)}`)
      if (seq !== latest.current) return
      setRows(data.customers)
      setOnboarding(data.onboarding ?? null)
    } catch (e) {
      if (seq === latest.current) setError(e instanceof Error ? e.message : "Could not load vault")
    } finally {
      if (seq === latest.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => load(q), 250)
    return () => clearTimeout(t)
  }, [q, load])

  const withFiles = rows.filter((r) => r.fileCount > 0).length

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={<FolderLock />}
        title="Vault"
        description="Customer-wise documents, organised by financial year (April–March) and then by Sales, Approvals, Legal, Operations, Finance, Impact and Awareness. Files are stored privately in Cloudflare R2 and open only for signed-in admins."
        search={<AdminSearchInput value={q} onChange={setQ} placeholder="Search customer, ID or city…" />}
        actions={<AdminRefreshButton loading={loading} onClick={() => load(q)} />}
      />
      {error ? (
        <AdminEmptyState
          title="Vault unavailable"
          description={error}
          action={<Button variant="outline" onClick={() => load(q)}>Try again</Button>}
        />
      ) : loading && !rows.length ? (
        <div className="flex justify-center py-20 text-[#86868b]">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : !rows.length ? (
        <AdminEmptyState title="No customers found" description="Try another search." />
      ) : (
        <>
          <p className="text-[13px] text-[#6e6e73]">
            {rows.length} customers{q ? " match" : ""} · {withFiles} with files
          </p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {!q && (
              <button
                type="button"
                onClick={() => onOpen(ONBOARDING_ID)}
                className={cn(card, "flex items-center gap-3 p-4 text-left ring-1 ring-[#f6d8bf] transition hover:ring-[#f26a1b]")}
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#fff1e6] text-[#f26a1b]">
                  <FolderOpen className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium text-[#1d1d1f]">{ONBOARDING_LABEL}</p>
                  <p className="truncate text-[12px] text-[#86868b]">Quotations &amp; proposals for clients without a customer ID</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[14px] font-semibold text-[#1d1d1f]">{onboarding?.fileCount ?? 0}</p>
                  <p className="text-[11px] text-[#86868b]">{onboarding?.lastUpload ? fmtDate(onboarding.lastUpload) : "files"}</p>
                </div>
              </button>
            )}
            {rows.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onOpen(r.id)}
                className={cn(card, "flex items-center gap-3 p-4 text-left transition hover:ring-1 hover:ring-[#c8e6d4]")}
              >
                <div
                  className={cn(
                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
                    r.fileCount ? "bg-[#e8f5e9] text-[#1B7339]" : "bg-[#f5f5f3] text-[#a1a1a6]",
                  )}
                >
                  {r.fileCount ? <FolderOpen className="h-5 w-5" /> : <Folder className="h-5 w-5" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium text-[#1d1d1f]">
                    <span className="mr-1.5 font-semibold text-[#1B7339]">{r.id}</span>
                    {r.companyName}
                  </p>
                  <p className="truncate text-[12px] text-[#86868b]">
                    {r.city || "—"}
                    {r.isGroup ? " · Group" : ""}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[14px] font-semibold text-[#1d1d1f]">{r.fileCount}</p>
                  <p className="text-[11px] text-[#86868b]">{r.lastUpload ? fmtDate(r.lastUpload) : "files"}</p>
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function CustomerVault({
  customerId,
  fy,
  folder,
  go,
  onBack,
}: {
  customerId: string
  fy: string | null
  folder: string | null
  go: (fy: string | null, folder: string | null) => void
  onBack: () => void
}) {
  const [customer, setCustomer] = useState<VaultCustomer | null>(null)
  const [years, setYears] = useState<VaultYear[]>([])
  const [folders, setFolders] = useState<VaultFolder[]>([])
  const [files, setFiles] = useState<VaultFile[]>([])
  const [maxBytes, setMaxBytes] = useState(10 * 1024 * 1024)
  const [chunkBytes, setChunkBytes] = useState(3.5 * 1024 * 1024)
  const [progress, setProgress] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [newFolder, setNewFolder] = useState("")
  const [filter, setFilter] = useState("")
  const inputRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [data, list] = await Promise.all([
        getVaultJson(`/api/admin/vault?customerId=${encodeURIComponent(customerId)}`),
        // Only supplies the customer's name; the files still open without it.
        getVaultJson(`/api/admin/vault?q=${encodeURIComponent(customerId)}`).catch(() => null),
      ])
      setYears(data.years)
      setFolders(data.folders)
      setFiles(data.files)
      setMaxBytes(data.maxBytes)
      if (data.chunkBytes) setChunkBytes(data.chunkBytes)
      setCustomer((list?.customers as VaultCustomer[] | undefined)?.find((c) => c.id === customerId) ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load vault")
    } finally {
      setLoading(false)
    }
  }, [customerId])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(t)
  }, [notice])

  useEffect(() => setFilter(""), [fy, folder])

  const yearFolders = useMemo(() => folders.filter((f) => f.fy === fy), [folders, fy])
  const yearFiles = useMemo(() => files.filter((f) => f.fy === fy), [files, fy])
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return yearFiles.filter((f) => f.folder === folder && (!q || f.name.toLowerCase().includes(q)))
  }, [yearFiles, folder, filter])
  const activeFolder = yearFolders.find((f) => f.name === folder)
  const tree = useMemo(() => groupMonthFolders(yearFolders), [yearFolders])
  // The top-level folder being viewed, and the month inside it when one is open.
  const openTop = tree.find((f) => f.name === folder || f.months.some((m) => m.name === folder))
  const openMonth = openTop && openTop.name !== folder ? parseMonthFolder(folder ?? "") : null
  const folderPath = openMonth ? `${openMonth.parent} / ${openMonth.label}` : folder

  const upload = async (list: FileList | File[] | null) => {
    if (!fy || !folder) return
    const chosen = Array.from(list ?? [])
    if (!chosen.length) return
    const big = chosen.filter((f) => f.size > maxBytes)
    const ok = chosen.filter((f) => f.size <= maxBytes)
    const maxMb = Math.round(maxBytes / 1048576)
    if (big.length) setNotice({ tone: "err", text: `Over ${maxMb} MB, not uploaded: ${big.map((f) => f.name).join(", ")}` })
    if (!ok.length) return
    setUploading(true)
    let done = 0
    try {
      // Each request must stay under the 4.5 MB function body limit: one request per file,
      // and files larger than one piece are sent in pieces that the server joins together.
      const send = async (f: File, blob: Blob, extra?: Record<string, string>) => {
        const fd = new FormData()
        fd.append("customerId", customerId)
        fd.append("fy", fy)
        fd.append("folder", folder)
        for (const [k, v] of Object.entries(extra ?? {})) fd.append(k, v)
        fd.append("file", blob, f.name)
        const res = await fetch("/api/admin/vault", { method: "POST", body: fd })
        const data = await res.json().catch(() => ({ success: false, error: res.status === 413 ? "File too large" : "Upload failed" }))
        if (!res.ok || !data.success) throw new Error(`${f.name}: ${data.error || "Upload failed"}`)
      }
      for (const f of ok) {
        if (f.size <= chunkBytes) {
          setProgress(`Uploading ${f.name}…`)
          await send(f, f)
        } else {
          const parts = Math.ceil(f.size / chunkBytes)
          const uploadId = crypto.randomUUID()
          for (let i = 0; i < parts; i++) {
            setProgress(`Uploading ${f.name}… ${Math.round((i / parts) * 100)}%`)
            await send(f, f.slice(i * chunkBytes, Math.min(f.size, (i + 1) * chunkBytes)), {
              uploadId,
              part: String(i),
              parts: String(parts),
              size: String(f.size),
              fileName: f.name,
              contentType: f.type,
            })
          }
        }
        done++
      }
      if (!big.length) setNotice({ tone: "ok", text: `${done} file${done === 1 ? "" : "s"} uploaded to ${fy} / ${folderPath}` })
    } catch (e) {
      setNotice({ tone: "err", text: e instanceof Error ? e.message : "Upload failed" })
    } finally {
      setUploading(false)
      setProgress(null)
      if (inputRef.current) inputRef.current.value = ""
      load()
    }
  }

  const addFolder = async () => {
    const name = newFolder.trim()
    if (!name || !fy) return
    const res = await fetch("/api/admin/vault", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create-folder", customerId, fy, name }),
    })
    const data = await res.json()
    if (!res.ok || !data.success) {
      setNotice({ tone: "err", text: data.error || "Could not create folder" })
      return
    }
    setNewFolder("")
    await load()
  }

  const removeFolder = async (name: string) => {
    if (!fy || !confirm(`Delete the empty folder "${name}" from ${fy}?`)) return
    const res = await fetch(
      `/api/admin/vault?customerId=${encodeURIComponent(customerId)}&fy=${encodeURIComponent(fy)}&folder=${encodeURIComponent(name)}`,
      { method: "DELETE" },
    )
    const data = await res.json()
    if (!res.ok || !data.success) setNotice({ tone: "err", text: data.error || "Could not delete folder" })
    else {
      go(fy, null)
      load()
    }
  }

  const removeFile = async (f: VaultFile) => {
    if (!confirm(`Delete "${f.name}" permanently? This removes it from Cloudflare storage.`)) return
    const res = await fetch(`/api/admin/vault?id=${encodeURIComponent(f.id)}`, { method: "DELETE" })
    const data = await res.json()
    if (!res.ok || !data.success) setNotice({ tone: "err", text: data.error || "Could not delete file" })
    else {
      setNotice({ tone: "ok", text: `Deleted ${f.name}` })
      load()
    }
  }

  const moveFile = async (f: VaultFile, target: string) => {
    if (target === f.folder) return
    const res = await fetch("/api/admin/vault", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "move", id: f.id, folder: target }),
    })
    const data = await res.json()
    if (!res.ok || !data.success) setNotice({ tone: "err", text: data.error || "Could not move file" })
    else {
      setNotice({ tone: "ok", text: `Moved ${f.name} to ${target}` })
      load()
    }
  }

  const isOnboarding = customerId === ONBOARDING_ID
  const name = isOnboarding ? ONBOARDING_LABEL : customer?.companyName ?? customerId
  const crumbs: { label: string; onClick?: () => void }[] = [
    { label: "All customers", onClick: onBack },
    { label: name, onClick: fy ? () => go(null, null) : undefined },
    ...(fy ? [{ label: fy, onClick: folder ? () => go(fy, null) : undefined }] : []),
    ...(fy && openMonth ? [{ label: openMonth.parent, onClick: () => go(fy, openMonth.parent) }] : []),
    ...(fy && folder ? [{ label: openMonth?.label ?? folder }] : []),
  ]
  const title = openMonth?.label ?? folder ?? fy ?? name

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <nav className="flex flex-wrap items-center gap-1 text-[12px] text-[#86868b]" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 ? <ChevronRight className="h-3 w-3" /> : <ArrowLeft className="h-3 w-3" />}
                {c.onClick ? (
                  <button type="button" onClick={c.onClick} className="hover:text-[#1B7339] hover:underline">
                    {c.label}
                  </button>
                ) : (
                  <span className="font-medium text-[#1d1d1f]">{c.label}</span>
                )}
              </span>
            ))}
          </nav>
          <h1 className="admin-page-title">{title}</h1>
          <p className="admin-page-desc">
            {fy ? `${name} · ` : ""}
            {isOnboarding ? "One folder per client" : customerId}
            {customer?.city ? ` · ${customer.city}` : ""} ·{" "}
            {fy ? `${yearFiles.length} file${yearFiles.length === 1 ? "" : "s"} in ${fy}` : `${files.length} file${files.length === 1 ? "" : "s"}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isOnboarding && (
            <Button asChild variant="outline" size="sm" className="rounded-full">
              <a href={`/admin/customers/${encodeURIComponent(customerId)}/profile`} target="_blank" rel="noreferrer">
                Customer profile <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
              </a>
            </Button>
          )}
          <AdminRefreshButton loading={loading} onClick={load} />
        </div>
      </div>

      {notice ? (
        <div
          className={cn(
            "rounded-xl px-4 py-2.5 text-[13px]",
            notice.tone === "ok" ? "bg-[#e8f5e9] text-[#1b7339]" : "bg-[#FFEBEE] text-[#C62828]",
          )}
        >
          {notice.text}
        </div>
      ) : null}

      {error ? (
        <AdminEmptyState
          title="Vault unavailable"
          description={error}
          action={<Button variant="outline" onClick={() => load()}>Try again</Button>}
        />
      ) : loading && !years.length ? (
        <div className="flex justify-center py-20 text-[#86868b]">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : !fy ? (
        /* Level 1: financial years */
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {years.map((y) => (
            <button
              key={y.fy}
              type="button"
              onClick={() => go(y.fy, null)}
              className={cn(card, "flex items-center gap-3 p-4 text-left transition hover:ring-1 hover:ring-[#c8e6d4]")}
            >
              <div
                className={cn(
                  "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
                  y.count ? "bg-[#e8f5e9] text-[#1B7339]" : "bg-[#f5f5f3] text-[#a1a1a6]",
                )}
              >
                {y.count ? <FolderOpen className="h-5 w-5" /> : <Folder className="h-5 w-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-semibold text-[#1d1d1f]">{y.fy}</p>
                <p className="text-[12px] text-[#86868b]">
                  Apr {y.fy.slice(0, 4)} – Mar 20{y.fy.slice(5)}
                </p>
              </div>
              <div className="shrink-0 text-right">
                {y.current ? (
                  <span className="mb-1 inline-block rounded-full bg-[#e8f5e9] px-2 py-0.5 text-[10px] font-semibold text-[#1B7339]">
                    Current
                  </span>
                ) : null}
                <p className="text-[12px] text-[#6e6e73]">
                  {y.count} file{y.count === 1 ? "" : "s"}
                </p>
              </div>
            </button>
          ))}
        </div>
      ) : !folder ? (
        /* Level 2: folders of one year */
        <div className={cn(card, "overflow-hidden")}>
          <ul className="divide-y divide-[#ebe9e4]">
            {tree.map((f) => (
              <li key={f.name}>
                <button
                  type="button"
                  onClick={() => go(fy, f.name)}
                  className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-[#f7fbf7]"
                >
                  {f.total ? (
                    <FolderOpen className="h-5 w-5 shrink-0 text-[#1B7339]" />
                  ) : (
                    <Folder className="h-5 w-5 shrink-0 text-[#a1a1a6]" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-[15px] text-[#1d1d1f]">{f.name}</span>
                  <span className="text-[12px] text-[#86868b]">
                    {f.months.length ? `${f.months.length} month${f.months.length === 1 ? "" : "s"} · ` : ""}
                    {f.total} file{f.total === 1 ? "" : "s"}
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#c7c7cc]" />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2 border-t border-[#ebe9e4] bg-[#fafaf8] px-5 py-3">
            <Input
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addFolder()}
              placeholder={`New folder in ${fy}`}
              className="h-9 max-w-xs bg-white text-[13px]"
              maxLength={60}
            />
            <Button size="sm" variant="outline" className="h-9 rounded-full" onClick={addFolder} disabled={!newFolder.trim()}>
              <FolderPlus className="mr-1.5 h-4 w-4" /> Create folder
            </Button>
          </div>
        </div>
      ) : (
        /* Level 3: files of one folder */
        <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
          <aside className={cn(card, "h-fit p-3")}>
            <p className="px-2 pb-2 text-[11px] font-medium uppercase tracking-wide text-[#86868b]">{fy}</p>
            <ul className="space-y-0.5">
              {tree.map((f) => (
                <li key={f.name}>
                  <button
                    type="button"
                    onClick={() => go(fy, f.name)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px]",
                      folder === f.name ? "bg-[#eef7ef] font-medium text-[#1B7339]" : "text-[#1d1d1f] hover:bg-[#f5f5f3]",
                    )}
                  >
                    {folder === f.name ? (
                      <FolderOpen className="h-4 w-4 shrink-0" />
                    ) : (
                      <Folder className="h-4 w-4 shrink-0 text-[#a1a1a6]" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className="text-[11px] text-[#86868b]">{f.total}</span>
                  </button>
                  {openTop?.name === f.name && f.months.length ? (
                    <ul className="ml-4 mt-0.5 space-y-0.5 border-l border-[#ebe9e4] pl-2">
                      {f.months.map((m) => (
                        <li key={m.name}>
                          <button
                            type="button"
                            onClick={() => go(fy, m.name)}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px]",
                              folder === m.name ? "bg-[#eef7ef] font-medium text-[#1B7339]" : "text-[#1d1d1f] hover:bg-[#f5f5f3]",
                            )}
                          >
                            <span className="min-w-0 flex-1 truncate">{m.label}</span>
                            <span className="text-[11px] text-[#86868b]">{m.count}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          </aside>

          <div className="space-y-4">
            {openTop?.name === folder && openTop.months.length ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {openTop.months.map((m) => (
                  <button
                    key={m.name}
                    type="button"
                    onClick={() => go(fy, m.name)}
                    className={cn(card, "flex items-center gap-3 p-4 text-left transition hover:ring-1 hover:ring-[#c8e6d4]")}
                  >
                    <FolderOpen className="h-5 w-5 shrink-0 text-[#1B7339]" />
                    <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-[#1d1d1f]">{m.label}</span>
                    <span className="text-[12px] text-[#86868b]">
                      {m.count} file{m.count === 1 ? "" : "s"}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                upload(e.dataTransfer.files)
              }}
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-[18px] border-2 border-dashed px-6 py-7 text-center transition",
                dragOver ? "border-[#1B7339] bg-[#f3faf4]" : "border-[#dcdcd7] bg-white",
              )}
            >
              <Upload className="h-6 w-6 text-[#1B7339]" />
              <p className="text-[14px] text-[#1d1d1f]">
                Drop files here or{" "}
                <button type="button" className="font-medium text-[#1B7339] hover:underline" onClick={() => inputRef.current?.click()}>
                  browse
                </button>{" "}
                — they go into{" "}
                <span className="font-semibold">
                  {fy} / {folderPath}
                </span>
              </p>
              <p className="text-[12px] text-[#86868b]">PDF, images, Word, Excel… up to {Math.round(maxBytes / 1048576)} MB each</p>
              {uploading ? (
                <p className="flex items-center gap-1.5 text-[12px] text-[#1B7339]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> {progress ?? "Uploading…"}
                </p>
              ) : null}
              <input ref={inputRef} type="file" multiple hidden onChange={(e) => upload(e.target.files)} />
            </div>

            <div className={cn(card, "p-4")}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[15px] font-semibold text-[#1d1d1f]">
                  {openMonth?.label ?? folder} <span className="text-[13px] font-normal text-[#86868b]">({shown.length})</span>
                </p>
                <div className="flex items-center gap-2">
                  {activeFolder && !activeFolder.isDefault && activeFolder.count === 0 ? (
                    <Button size="sm" variant="ghost" className="h-8 rounded-full text-[#C62828]" onClick={() => removeFolder(activeFolder.name)}>
                      <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete folder
                    </Button>
                  ) : null}
                  <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter files…" className="h-8 w-44 rounded-full text-[13px]" />
                </div>
              </div>
              {shown.length ? (
                <ul className="divide-y divide-[#f2f1ee]">
                  {shown.map((f) => {
                    const Icon = fileIcon(f.contentType)
                    return (
                      <li key={f.id} className="flex flex-wrap items-center gap-3 py-2.5">
                        <Icon className="h-5 w-5 shrink-0 text-[#6e6e73]" />
                        <div className="min-w-0 flex-1">
                          <a
                            href={`/api/admin/vault/file/${f.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="block truncate text-[14px] text-[#1d1d1f] hover:text-[#1B7339] hover:underline"
                            title={f.name}
                          >
                            {f.name}
                          </a>
                          <p className="text-[11px] text-[#86868b]">
                            {fmtSize(f.size)} · {fmtDate(f.createdAt)}
                            {f.uploadedBy ? ` · ${f.uploadedBy}` : ""}
                          </p>
                        </div>
                        <Select value={f.folder} onValueChange={(v) => moveFile(f, v)}>
                          <SelectTrigger className="h-8 w-[150px] rounded-full text-[12px]" aria-label="Move to folder">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {yearFolders.map((fo) => (
                              <SelectItem key={fo.name} value={fo.name}>
                                {fo.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button asChild size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label="View">
                          <a href={`/api/admin/vault/file/${f.id}`} target="_blank" rel="noreferrer">
                            <Eye className="h-4 w-4" />
                          </a>
                        </Button>
                        <Button asChild size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label="Download">
                          <a href={`/api/admin/vault/file/${f.id}?download=1`}>
                            <Download className="h-4 w-4" />
                          </a>
                        </Button>
                        <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-[#C62828]" onClick={() => removeFile(f)} aria-label="Delete">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="py-10 text-center text-[13px] text-[#86868b]">
                  {filter ? "No file matches this filter." : "No files here yet — drop some above."}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
