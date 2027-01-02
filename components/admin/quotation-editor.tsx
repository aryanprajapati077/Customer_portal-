"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  ArrowDown, ArrowUp, Bold, Eye, EyeOff, FilePlus2, Loader2, Plus, RefreshCw, RotateCcw, Save, Star, Trash2, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { computeQuotation, coverName, formatDate, quotationErrors, type QuotationConfig } from "@/lib/quotation"
import {
  BLOCK_LABELS,
  defaultContent,
  isDefaultContent,
  newBlock,
  type Block,
  type BlockKind,
  type QuotationContent,
  type TextPage,
} from "@/lib/quotation-content"

export type QuotationTemplate = { id: string; name: string; isDefault: boolean; content: QuotationContent }

// Same palette as the PDF; sizes are PDF points × 1.333 (A4 at 96 dpi).
const NAVY = "#22284c"
const ORANGE = "#d3720f"
const TINT = "#f6f4f0"
const HAIR = "#e2e4e9"
const INK = "#1b1d2a"
const MUTED = "#6b6f80"
const px = (pt: number) => `${(pt * 1.333).toFixed(1)}px`

const FONT_CSS = `
@font-face{font-family:QPoppins;src:url(/fonts/Poppins-Regular.ttf);font-weight:400}
@font-face{font-family:QPoppins;src:url(/fonts/Poppins-Medium.ttf);font-weight:500}
@font-face{font-family:QPoppins;src:url(/fonts/Poppins-SemiBold.ttf);font-weight:600}
@font-face{font-family:QPoppins;src:url(/fonts/Poppins-Bold.ttf);font-weight:700}
.qpaper,.qpaper textarea{font-family:QPoppins,ui-sans-serif,sans-serif}
.qpaper textarea::placeholder{color:#b3b6c2;font-style:italic}
`

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

type PageKey = "cover" | "commercials" | "complimentary" | "invoice" | "scope" | "client" | `extra-${number}`

// ── Editable text ────────────────────────────────────────────────────────

type ETProps = {
  value: string
  onChange: (v: string) => void
  style?: React.CSSProperties
  className?: string
  placeholder?: string
  /** Single line: Enter does not add a line break */
  single?: boolean
  fid?: string
  onEnter?: () => void
  onEmptyBackspace?: () => void
}

/** A textarea that looks like the printed text and grows with its content. */
function ET({ value, onChange, style, className, placeholder, single, fid, onEnter, onEmptyBackspace }: ETProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const fit = useCallback(() => {
    const el = ref.current
    if (!el) return
    el.style.height = "0px"
    el.style.height = `${el.scrollHeight}px`
  }, [])
  useLayoutEffect(fit, [value, fit])
  // Re-measure once Poppins has loaded: it wraps differently from the fallback font.
  useEffect(() => {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined
    if (!fonts) return
    fonts.ready.then(fit)
    fonts.addEventListener?.("loadingdone", fit)
    return () => fonts.removeEventListener?.("loadingdone", fit)
  }, [fit])
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === "undefined") return
    let w = el.clientWidth
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== w) {
        w = el.clientWidth
        fit()
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [fit])
  return (
    <textarea
      ref={ref}
      rows={1}
      data-fid={fid}
      value={value}
      placeholder={placeholder}
      spellCheck
      onChange={(e) => onChange(single ? e.target.value.replace(/\r?\n/g, " ") : e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey && (single || onEnter)) {
          e.preventDefault()
          onEnter?.()
        } else if (e.key === "Backspace" && !value && onEmptyBackspace) {
          e.preventDefault()
          onEmptyBackspace()
        }
      }}
      className={cn(
        "block w-full resize-none overflow-hidden border-0 bg-transparent p-0 outline-none rounded-[2px]",
        "hover:bg-amber-50 focus:bg-amber-50 focus:shadow-[0_0_0_2px_#fcd34d]",
        className,
      )}
      style={{ color: INK, ...style }}
    />
  )
}

/** Value that comes from the quotation form (not editable here). */
function Chip({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <span
      title="Comes from the quotation form"
      className="rounded-[2px] bg-sky-50 outline outline-1 outline-dashed outline-sky-300"
      style={style}
    >
      {children}
    </span>
  )
}

function IconBtn({ title, onClick, children, danger }: { title: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "flex h-6 w-6 items-center justify-center rounded border bg-white text-slate-500 shadow-sm hover:text-slate-900",
        danger && "hover:border-red-300 hover:text-red-600",
      )}
    >
      {children}
    </button>
  )
}

function AddBlockMenu({ onAdd, label = "Add section", compact }: { onAdd: (k: BlockKind) => void; label?: string; compact?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <button
            type="button"
            title="Insert below"
            className="flex h-6 w-6 items-center justify-center rounded border bg-white text-slate-500 shadow-sm hover:text-slate-900"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="button"
            className="mt-3 flex w-full items-center justify-center gap-1 rounded border border-dashed border-slate-300 py-1.5 text-xs text-slate-500 hover:border-amber-400 hover:text-amber-700"
            style={{ fontFamily: "system-ui, sans-serif" }}
          >
            <Plus className="h-3.5 w-3.5" /> {label}
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="z-[70]">
        {(Object.keys(BLOCK_LABELS) as BlockKind[]).map((k) => (
          <DropdownMenuItem key={k} onSelect={() => onAdd(k)}>
            {BLOCK_LABELS[k]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ── Page chrome ──────────────────────────────────────────────────────────

function Paper({ children, padTop = 90 }: { children: React.ReactNode; padTop?: number }) {
  return (
    <div
      className="qpaper relative mx-auto bg-white shadow-[0_2px_16px_rgba(0,0,0,0.12)]"
      style={{ width: 794, minHeight: 1123, paddingTop: px(padTop), paddingBottom: px(66), paddingLeft: px(57), paddingRight: px(57) }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/quotation-assets/header.jpg" alt="" className="pointer-events-none absolute left-0 top-0 w-full" style={{ height: px(66.4) }} />
      {children}
      <div
        className="absolute flex justify-between"
        style={{ bottom: px(34), left: px(57), right: px(57), borderTop: `1px solid ${HAIR}`, paddingTop: px(9), fontSize: px(7.4), color: MUTED }}
      >
        <span>www.buffindia.com · accounts@buffindia.com</span>
      </div>
    </div>
  )
}

function FormNote({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="my-4 rounded border border-dashed border-sky-300 bg-sky-50/70 px-4 py-3 text-center text-sky-800"
      style={{ fontFamily: "system-ui, sans-serif", fontSize: 12 }}
    >
      {children}
    </div>
  )
}

const S = {
  p: { fontSize: px(10), lineHeight: 1.5 } as React.CSSProperties,
  h1: { fontSize: px(19), fontWeight: 700, color: NAVY, lineHeight: 1.3 } as React.CSSProperties,
  sub: { fontSize: px(11), color: MUTED, lineHeight: 1.4 } as React.CSSProperties,
  secT: { fontSize: px(9), fontWeight: 700, color: ORANGE, letterSpacing: 0.2 } as React.CSSProperties,
  li: { fontSize: px(10.2), lineHeight: 1.45 } as React.CSSProperties,
}

function TitleEd({ pg, set }: { pg: TextPage; set: (patch: Partial<TextPage>) => void }) {
  return (
    <div>
      <ET single value={pg.title} onChange={(v) => set({ title: v })} style={S.h1} placeholder="Page title" />
      <ET single value={pg.subtitle} onChange={(v) => set({ subtitle: v })} style={{ ...S.sub, marginTop: 2 }} placeholder="Subtitle (optional)" />
      <div style={{ width: px(51), height: px(2.2), background: ORANGE, marginTop: px(14), marginBottom: px(22) }} />
    </div>
  )
}

// ── Blocks ───────────────────────────────────────────────────────────────

type Mut = (fn: (blocks: Block[]) => void) => void

function BlocksEditor({
  blocks, mut, cover = false, fp, focus,
}: { blocks: Block[]; mut: Mut; cover?: boolean; fp: string; focus: (fid: string) => void }) {
  const move = (i: number, d: -1 | 1) =>
    mut((b) => {
      const j = i + d
      if (j < 0 || j >= b.length) return
      ;[b[i], b[j]] = [b[j], b[i]]
    })
  const insert = (at: number, k: BlockKind) => {
    mut((b) => {
      b.splice(at, 0, newBlock(k))
    })
    focus(`${fp}-b${at}-0`)
  }
  return (
    <div>
      {blocks.map((b, bi) => (
        <div key={bi} className="group/blk relative">
          <div className="absolute -left-[46px] top-0 z-10 hidden flex-col gap-0.5 group-hover/blk:flex group-focus-within/blk:flex">
            <IconBtn title="Move up" onClick={() => move(bi, -1)}><ArrowUp className="h-3.5 w-3.5" /></IconBtn>
            <IconBtn title="Move down" onClick={() => move(bi, 1)}><ArrowDown className="h-3.5 w-3.5" /></IconBtn>
            <AddBlockMenu compact onAdd={(k) => insert(bi + 1, k)} />
            <IconBtn danger title={`Delete ${BLOCK_LABELS[b.kind].toLowerCase()}`} onClick={() => mut((x) => { x.splice(bi, 1) })}>
              <Trash2 className="h-3.5 w-3.5" />
            </IconBtn>
          </div>
          <BlockEd b={b} bi={bi} mut={mut} cover={cover} fp={`${fp}-b${bi}`} focus={focus} first={bi === 0} />
        </div>
      ))}
      <AddBlockMenu onAdd={(k) => insert(blocks.length, k)} />
    </div>
  )
}

function BlockEd({
  b, bi, mut, cover, fp, focus, first,
}: { b: Block; bi: number; mut: Mut; cover: boolean; fp: string; focus: (fid: string) => void; first: boolean }) {
  const setB = (fn: (blk: Block) => void) => mut((bs) => fn(bs[bi]))
  switch (b.kind) {
    case "heading":
      return cover ? (
        <ET single fid={`${fp}-0`} value={b.text} onChange={(v) => setB((x) => { (x as { text: string }).text = v })}
          style={{ ...S.secT, marginTop: px(10), marginBottom: px(6) }} placeholder="HEADING" />
      ) : (
        <div style={{ marginTop: first ? 0 : px(14), marginBottom: px(8), paddingBottom: px(5), borderBottom: `1px solid ${HAIR}` }}>
          <ET single fid={`${fp}-0`} value={b.text} onChange={(v) => setB((x) => { (x as { text: string }).text = v })} style={S.secT} placeholder="HEADING" />
        </div>
      )
    case "paragraph":
      return (
        <ET fid={`${fp}-0`} value={b.text} onChange={(v) => setB((x) => { (x as { text: string }).text = v })}
          style={{ ...(cover ? S.p : S.li), marginBottom: cover ? px(8) : px(4) }} placeholder="Type a paragraph…" />
      )
    case "highlights":
      return (
        <div style={{ marginBottom: px(14) }}>
          {b.items.map((t, i) => (
            <div key={i} className="group/it relative flex items-center" style={{ minHeight: px(25), borderBottom: `1px solid ${HAIR}`, paddingTop: 3, paddingBottom: 3 }}>
              <span style={{ fontSize: px(9), fontWeight: 700, color: ORANGE, width: px(31), flexShrink: 0 }}>{String(i + 1).padStart(2, "0")}</span>
              <ET
                fid={`${fp}-${i}`}
                value={t}
                onChange={(v) => setB((x) => { (x as { items: string[] }).items[i] = v })}
                style={{ fontSize: px(10.5), fontWeight: 700, color: NAVY }}
                placeholder="Highlight"
                onEnter={() => { setB((x) => { (x as { items: string[] }).items.splice(i + 1, 0, "") }); focus(`${fp}-${i + 1}`) }}
                onEmptyBackspace={() => { setB((x) => { (x as { items: string[] }).items.splice(i, 1) }); focus(`${fp}-${Math.max(0, i - 1)}`) }}
              />
              <RowDel onClick={() => setB((x) => { (x as { items: string[] }).items.splice(i, 1) })} />
            </div>
          ))}
          <AddRow label="Add highlight" onClick={() => { setB((x) => { (x as { items: string[] }).items.push("") }); focus(`${fp}-${b.items.length}`) }} />
        </div>
      )
    case "steps":
      return (
        <div>
          <div className="flex" style={{ gap: px(8.5) }}>
            {b.items.map((st, i) => (
              <div key={i} className="group/it relative flex-1" style={{ background: TINT, borderTop: `3px solid ${ORANGE}`, padding: px(9), paddingTop: px(7), minHeight: px(111) }}>
                <div style={{ fontSize: px(20), fontWeight: 700, color: ORANGE, lineHeight: 1.2 }}>{String(i + 1).padStart(2, "0")}</div>
                <ET single fid={`${fp}-${i}`} value={st.title} onChange={(v) => setB((x) => { (x as { items: { title: string }[] }).items[i].title = v })}
                  style={{ fontSize: px(10.2), fontWeight: 700, color: NAVY, marginBottom: 3 }} placeholder="Title" />
                <ET value={st.text} onChange={(v) => setB((x) => { (x as { items: { text: string }[] }).items[i].text = v })}
                  style={{ fontSize: px(8.6), color: MUTED, lineHeight: 1.45 }} placeholder="Description" />
                <RowDel onClick={() => setB((x) => { (x as { items: unknown[] }).items.splice(i, 1) })} />
              </div>
            ))}
          </div>
          {b.items.length < 6 && (
            <AddRow label="Add step" onClick={() => { setB((x) => { (x as { items: { title: string; text: string }[] }).items.push({ title: "", text: "" }) }); focus(`${fp}-${b.items.length}`) }} />
          )}
        </div>
      )
    case "list":
      return (
        <div>
          {b.items.map((it, i) => (
            <div key={i}>
              <div className="group/it relative flex" style={{ marginBottom: px(3.5) }}>
                <span style={{ ...S.li, width: px(17), flexShrink: 0 }}>{i + 1}.</span>
                <ET
                  fid={`${fp}-${i}`}
                  value={it.text}
                  onChange={(v) => setB((x) => { (x as { items: { text: string }[] }).items[i].text = v })}
                  style={S.li}
                  placeholder="List item"
                  onEnter={() => { setB((x) => { (x as { items: { text: string; sub: string[] }[] }).items.splice(i + 1, 0, { text: "", sub: [] }) }); focus(`${fp}-${i + 1}`) }}
                  onEmptyBackspace={() => { setB((x) => { (x as { items: unknown[] }).items.splice(i, 1) }); focus(`${fp}-${Math.max(0, i - 1)}`) }}
                />
                <div className="absolute -right-[60px] top-0 hidden gap-0.5 group-hover/it:flex group-focus-within/it:flex">
                  <IconBtn title="Add a sub-point (a, b, c…)" onClick={() => { setB((x) => { (x as { items: { sub: string[] }[] }).items[i].sub.push("") }); focus(`${fp}-${i}s${it.sub.length}`) }}>
                    <Plus className="h-3 w-3" />
                  </IconBtn>
                  <IconBtn danger title="Delete point" onClick={() => setB((x) => { (x as { items: unknown[] }).items.splice(i, 1) })}>
                    <X className="h-3 w-3" />
                  </IconBtn>
                </div>
              </div>
              {it.sub.map((sub, j) => (
                <div key={j} className="group/it relative flex" style={{ marginLeft: px(17), marginBottom: px(1.5) }}>
                  <span style={{ ...S.li, width: px(20), flexShrink: 0 }}>{String.fromCharCode(97 + (j % 26))}.</span>
                  <ET
                    fid={`${fp}-${i}s${j}`}
                    value={sub}
                    onChange={(v) => setB((x) => { (x as { items: { sub: string[] }[] }).items[i].sub[j] = v })}
                    style={S.li}
                    placeholder="Sub-point"
                    onEnter={() => { setB((x) => { (x as { items: { sub: string[] }[] }).items[i].sub.splice(j + 1, 0, "") }); focus(`${fp}-${i}s${j + 1}`) }}
                    onEmptyBackspace={() => { setB((x) => { (x as { items: { sub: string[] }[] }).items[i].sub.splice(j, 1) }); focus(j ? `${fp}-${i}s${j - 1}` : `${fp}-${i}`) }}
                  />
                  <RowDel onClick={() => setB((x) => { (x as { items: { sub: string[] }[] }).items[i].sub.splice(j, 1) })} />
                </div>
              ))}
            </div>
          ))}
          <AddRow label="Add point" onClick={() => { setB((x) => { (x as { items: { text: string; sub: string[] }[] }).items.push({ text: "", sub: [] }) }); focus(`${fp}-${b.items.length}`) }} />
        </div>
      )
  }
}

function RowDel({ onClick }: { onClick: () => void }) {
  return (
    <div className="absolute -right-[30px] top-0 hidden group-hover/it:flex group-focus-within/it:flex">
      <IconBtn danger title="Delete" onClick={onClick}><X className="h-3 w-3" /></IconBtn>
    </div>
  )
}

function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-1 mt-0.5 inline-flex items-center gap-1 rounded px-1 text-[11px] text-slate-400 hover:bg-amber-50 hover:text-amber-700"
      style={{ fontFamily: "system-ui, sans-serif" }}
    >
      <Plus className="h-3 w-3" /> {label}
    </button>
  )
}

// ── The editor ───────────────────────────────────────────────────────────

export function QuotationEditor({
  open,
  onOpenChange,
  config,
  templates,
  onApply,
  onTemplatesChanged,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  config: QuotationConfig
  templates: QuotationTemplate[]
  onApply: (content: QuotationContent | null, templateId: string) => void
  onTemplatesChanged: () => Promise<void> | void
}) {
  const [draft, setDraft] = useState<QuotationContent>(() => defaultContent())
  const [templateId, setTemplateId] = useState("")
  const [page, setPage] = useState<PageKey>("cover")
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [busy, setBusy] = useState("")
  const [showPreview, setShowPreview] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewErr, setPreviewErr] = useState("")
  const [pendingFocus, setPendingFocus] = useState("")
  const baseline = useRef("")

  // Load the quotation's wording each time the editor opens.
  useEffect(() => {
    if (!open) return
    const c = clone(config.content ?? defaultContent())
    setDraft(c)
    baseline.current = JSON.stringify(c)
    setTemplateId(config.templateId)
    setPage("cover")
    setMsg(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!pendingFocus) return
    const el = document.querySelector<HTMLTextAreaElement>(`[data-fid="${pendingFocus}"]`)
    if (el) {
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
    setPendingFocus("")
  }, [pendingFocus, draft])

  const upd = (fn: (d: QuotationContent) => void) =>
    setDraft((prev) => {
      const n = clone(prev)
      fn(n)
      return n
    })

  // Live PDF preview (debounced) while the preview pane is open.
  const urlRef = useRef<string | null>(null)
  const refreshPreview = useCallback(async () => {
    const cfg = { ...config, content: draft }
    const errs = quotationErrors(cfg)
    if (errs.length) {
      setPreviewErr(`Fill these in the quotation form first: ${errs.join(" · ")}`)
      return
    }
    setPreviewBusy(true)
    setPreviewErr("")
    try {
      const res = await fetch("/api/admin/quotations/pdf?inline=1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Could not render the PDF")
      const url = URL.createObjectURL(await res.blob())
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      urlRef.current = url
      setPreviewUrl(url)
    } catch (e) {
      setPreviewErr(e instanceof Error ? e.message : "Could not render the PDF")
    } finally {
      setPreviewBusy(false)
    }
  }, [config, draft])
  useEffect(() => {
    if (!open || !showPreview) return
    const t = setTimeout(refreshPreview, 1200)
    return () => clearTimeout(t)
  }, [open, showPreview, refreshPreview])
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])

  const dirty = open && JSON.stringify(draft) !== baseline.current
  const tpl = templates.find((t) => t.id === templateId)
  const tplChanged = !!tpl && JSON.stringify(tpl.content) !== JSON.stringify(draft)

  const close = () => {
    if (dirty && !confirm("Discard your changes to the document?")) return
    onOpenChange(false)
  }
  const apply = () => {
    onApply(isDefaultContent(draft) ? null : clone(draft), templateId)
    onOpenChange(false)
  }
  const loadTemplate = (id: string) => {
    if (id === "__standard") {
      setDraft(defaultContent())
      setTemplateId("")
      setMsg({ kind: "ok", text: "Standard wording loaded." })
      return
    }
    const t = templates.find((x) => x.id === id)
    if (!t) return
    setDraft(clone(t.content))
    setTemplateId(t.id)
    setMsg({ kind: "ok", text: `Template “${t.name}” loaded.` })
  }
  const call = async (label: string, body: unknown, method = "POST", qs = "") => {
    setBusy(label)
    setMsg(null)
    try {
      const r = await fetch(`/api/admin/quotations/templates${qs}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "DELETE" ? undefined : JSON.stringify(body),
      })
      const d = await r.json()
      if (!r.ok || !d.success) throw new Error(d.error || "Request failed")
      await onTemplatesChanged()
      return d as { id?: string }
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : "Request failed" })
      return null
    } finally {
      setBusy("")
    }
  }
  const saveAsNew = async () => {
    const name = prompt("Name for this template (e.g. “Corporate – no complimentary”):", tpl ? `${tpl.name} (copy)` : "")?.trim()
    if (!name) return
    const d = await call("saveNew", { name, content: draft })
    if (d?.id) {
      setTemplateId(d.id)
      setMsg({ kind: "ok", text: `Saved as template “${name}”. Pick it next time from “Document template”.` })
    }
  }
  const updateTpl = async () => {
    if (!tpl || !confirm(`Overwrite template “${tpl.name}” with this wording?`)) return
    if (await call("update", { id: tpl.id, content: draft })) setMsg({ kind: "ok", text: `Template “${tpl.name}” updated.` })
  }
  const toggleDefault = async () => {
    if (!tpl) return
    if (await call("default", { id: tpl.id, isDefault: !tpl.isDefault }))
      setMsg({ kind: "ok", text: tpl.isDefault ? `“${tpl.name}” is no longer the default.` : `New quotations will start with “${tpl.name}”.` })
  }
  const renameTpl = async () => {
    if (!tpl) return
    const name = prompt("Rename template:", tpl.name)?.trim()
    if (!name || name === tpl.name) return
    if (await call("rename", { id: tpl.id, name })) setMsg({ kind: "ok", text: `Renamed to “${name}”.` })
  }
  const deleteTpl = async () => {
    if (!tpl || !confirm(`Delete template “${tpl.name}”? Quotations already made with it keep their wording.`)) return
    if (await call("delete", null, "DELETE", `?id=${tpl.id}`)) {
      setTemplateId("")
      setMsg({ kind: "ok", text: "Template deleted." })
    }
  }

  // Insert a placeholder / bold markers into the text box being edited.
  const insertText = (make: (sel: string) => string) => {
    const el = document.activeElement
    if (!(el instanceof HTMLTextAreaElement) || !el.closest(".qpaper")) {
      setMsg({ kind: "err", text: "Click into a text first, then use this button." })
      return
    }
    const sel = el.value.slice(el.selectionStart, el.selectionEnd)
    document.execCommand("insertText", false, make(sel))
  }

  const k = computeQuotation(config)
  const focus = (fid: string) => setPendingFocus(fid)
  const pageMut = (get: (d: QuotationContent) => Block[]): Mut => (fn) => upd((d) => fn(get(d)))

  const pages: { key: PageKey; label: string; hideKey?: keyof QuotationContent["hidden"]; show?: boolean }[] = [
    { key: "cover", label: "Cover letter" },
    { key: "commercials", label: "Proposed commercials" },
    { key: "complimentary", label: "Complimentary products", hideKey: "complimentary", show: config.complimentaryProducts.length > 0 },
    { key: "invoice", label: "Proforma invoice" },
    { key: "scope", label: "Scope & responsibilities", hideKey: "scope" },
    { key: "client", label: "Client responsibilities", hideKey: "client" },
    ...draft.extraPages.map((p, i) => ({ key: `extra-${i}` as PageKey, label: p.title || `Extra page ${i + 1}` })),
  ]
  const visiblePages = pages.filter((p) => p.show !== false)
  const curPage: PageKey = visiblePages.some((p) => p.key === page) ? page : "cover"

  const renderPage = () => {
    const cv = draft.cover
    if (curPage === "cover")
      return (
        <Paper padTop={92}>
          <p style={{ ...S.p, marginBottom: px(16) }}>Date: <Chip>{formatDate(config.date)}</Chip></p>
          <p style={S.p}>To</p>
          <p style={{ ...S.p, fontWeight: 700 }}><Chip>{coverName(config) || "Brand name (Trade name)"}</Chip></p>
          {config.city && <p style={{ ...S.p, fontWeight: 700 }}><Chip>{config.city}</Chip></p>}
          <ET single value={cv.subject} onChange={(v) => upd((d) => { d.cover.subject = v })}
            style={{ ...S.p, fontWeight: 700, color: NAVY, marginTop: px(16), marginBottom: px(16) }} placeholder="Subject (optional)" />
          <BlocksEditor blocks={cv.blocks} mut={pageMut((d) => d.cover.blocks)} cover fp="cv" focus={focus} />
          <ET single value={cv.signoff} onChange={(v) => upd((d) => { d.cover.signoff = v })} style={{ ...S.p, marginTop: px(10), marginBottom: px(4) }} placeholder="Sign-off" />
          <label className="group relative inline-block cursor-pointer" title="Show / hide signature">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/quotation-assets/signature.png" alt="" style={{ width: px(56), height: px(55), marginBottom: px(4), opacity: cv.showSignature ? 1 : 0.15 }} />
            <span className="absolute left-full top-1/2 ml-2 hidden -translate-y-1/2 items-center gap-1 whitespace-nowrap rounded bg-white px-1.5 py-0.5 text-[11px] shadow group-hover:flex" style={{ fontFamily: "system-ui, sans-serif" }}>
              <Checkbox checked={cv.showSignature} onCheckedChange={(v) => upd((d) => { d.cover.showSignature = v === true })} /> Signature
            </span>
          </label>
          <ET single value={cv.signerName} onChange={(v) => upd((d) => { d.cover.signerName = v })} style={{ ...S.p, fontWeight: 700 }} placeholder="Name" />
          <ET value={cv.signerLines} onChange={(v) => upd((d) => { d.cover.signerLines = v })} style={S.p} placeholder="Designation, company, website…" />
        </Paper>
      )
    if (curPage === "commercials") {
      const auto = k.singleType && k.singleType !== "Combo"
        ? `Annual AMC with Disposal Units on Rent (For ${k.singleType} Kiosk)`
        : "Annual AMC with Disposal Units on Rent"
      return (
        <Paper>
          <ET single value={draft.commercials.title} onChange={(v) => upd((d) => { d.commercials.title = v })} style={S.h1} placeholder="Page title" />
          <ET single value={draft.commercials.subtitle} onChange={(v) => upd((d) => { d.commercials.subtitle = v })} style={{ ...S.sub, marginTop: 2 }} placeholder={`${auto}  (automatic)`} />
          <div style={{ width: px(51), height: px(2.2), background: ORANGE, marginTop: px(14), marginBottom: px(22) }} />
          <FormNote>
            Kiosk photos, company name, location, kiosk counts and the price strip (Total cost, Discount, Surcharge, GST, Total amount,
            Complimentary) come from the quotation form.
          </FormNote>
          <div className="flex items-center" style={{ background: TINT, borderLeft: `3px solid ${ORANGE}`, padding: `${px(8)} ${px(12)}`, marginTop: px(17) }}>
            <div style={{ width: px(136) }}>
              <ET single value={draft.commercials.specialLabel} onChange={(v) => upd((d) => { d.commercials.specialLabel = v })} style={{ fontSize: px(8), fontWeight: 700, color: ORANGE }} />
            </div>
            <span style={{ ...S.p, flex: 1 }}><Chip>{config.specialConditions || "—"}</Chip></span>
          </div>
        </Paper>
      )
    }
    if (curPage === "complimentary")
      return (
        <Paper>
          <FormNote>
            The Kraft Reborn complimentary products page is a designed page. Choose its products in the quotation form under
            “More options”, or leave it out of this document with the switch on the left.
          </FormNote>
        </Paper>
      )
    if (curPage === "invoice") {
      const iv = draft.invoice
      const setIv = (patch: Partial<QuotationContent["invoice"]>) => upd((d) => { Object.assign(d.invoice, patch) })
      const cell = { fontSize: px(8.2), lineHeight: 1.4 } as React.CSSProperties
      const GRID = "#aeb3c1"
      return (
        <Paper padTop={92}>
          <div style={{ margin: `0 -${px(29)}` }}>
            <div className="flex items-center justify-center" style={{ background: NAVY, height: px(32) }}>
              <ET single value={iv.title} onChange={(v) => setIv({ title: v })} className="text-center hover:bg-white/10 focus:bg-white/10" style={{ fontSize: px(12), fontWeight: 700, color: "#fff" }} />
            </div>
            <div className="flex" style={{ border: `1px solid ${GRID}`, borderTop: 0 }}>
              <div className="flex-1" style={{ padding: px(6) }}>
                <ET single value={iv.seller} onChange={(v) => setIv({ seller: v })} style={{ fontSize: px(9), fontWeight: 700, color: NAVY, marginBottom: 2 }} />
                <ET value={iv.sellerLines} onChange={(v) => setIv({ sellerLines: v })} style={{ ...cell, color: MUTED }} />
              </div>
              <div className="flex flex-col justify-center" style={{ width: px(196), borderLeft: `1px solid ${GRID}`, padding: px(6), ...cell, color: MUTED }}>
                <div>PI No. <Chip style={{ color: INK, fontWeight: 700 }}>{config.piNo || "—"}</Chip></div>
                <div>Date <Chip>{formatDate(config.date)}</Chip></div>
                <div>Valid till <Chip>{formatDate(k.validTill)}</Chip></div>
              </div>
            </div>
            <FormNote>Billing / shipping addresses, the item table, totals and amount in words come from the quotation form.</FormNote>
            <div style={{ ...cell, fontWeight: 700, marginTop: px(8), marginBottom: px(4) }}>Bank Details :</div>
            <div className="grid grid-cols-[127fr_174fr_143fr_95fr]" style={{ border: `1px solid ${GRID}` }}>
              {["Bank Name", "Branch", "Account No.", "IFSC"].map((l, i) => (
                <div key={l} style={{ background: TINT, padding: `${px(4)} ${px(6)}`, fontSize: px(7.8), fontWeight: 700, color: NAVY, borderRight: i < 3 ? `1px solid ${GRID}` : 0 }}>{l}</div>
              ))}
              {(["bankName", "bankBranch", "bankAccount", "bankIfsc"] as const).map((key, i) => (
                <div key={key} style={{ padding: `${px(4)} ${px(6)}`, borderTop: `1px solid ${GRID}`, borderRight: i < 3 ? `1px solid ${GRID}` : 0 }}>
                  <ET single value={iv[key]} onChange={(v) => setIv({ [key]: v })} style={cell} />
                </div>
              ))}
            </div>
            <div className="flex" style={{ border: `1px solid ${GRID}`, marginTop: px(7) }}>
              <div style={{ width: px(184), background: TINT, padding: `${px(4)} ${px(6)}`, borderRight: `1px solid ${GRID}` }}>
                <ET single value={iv.specialLabel} onChange={(v) => setIv({ specialLabel: v })} style={{ fontSize: px(7.8), fontWeight: 700, color: NAVY }} />
              </div>
              <div className="flex-1" style={{ padding: `${px(4)} ${px(6)}`, ...cell }}><Chip>{config.specialConditions || "—"}</Chip></div>
            </div>
            <div className="flex" style={{ border: `1px solid ${GRID}`, marginTop: px(7) }}>
              <div className="flex-1" style={{ padding: px(6), borderRight: `1px solid ${GRID}` }}>
                <ET single value={iv.termsTitle} onChange={(v) => setIv({ termsTitle: v })} style={{ ...cell, fontWeight: 700, marginBottom: px(4) }} />
                {iv.terms.map((t, i) => (
                  <div key={i} className="group/it relative flex" style={{ fontSize: px(7.6), color: MUTED }}>
                    <span style={{ width: 14, flexShrink: 0, lineHeight: 1.45 }}>•</span>
                    <ET
                      fid={`tm-${i}`}
                      value={t}
                      onChange={(v) => upd((d) => { d.invoice.terms[i] = v })}
                      style={{ fontSize: px(7.6), color: MUTED, lineHeight: 1.45 }}
                      placeholder="Term"
                      onEnter={() => { upd((d) => { d.invoice.terms.splice(i + 1, 0, "") }); focus(`tm-${i + 1}`) }}
                      onEmptyBackspace={() => { upd((d) => { d.invoice.terms.splice(i, 1) }); focus(`tm-${Math.max(0, i - 1)}`) }}
                    />
                    <RowDel onClick={() => upd((d) => { d.invoice.terms.splice(i, 1) })} />
                  </div>
                ))}
                <AddRow label="Add term" onClick={() => { upd((d) => { d.invoice.terms.push("") }); focus(`tm-${iv.terms.length}`) }} />
                <ET value={iv.termsNote} onChange={(v) => setIv({ termsNote: v })} style={{ fontSize: px(7.6), color: MUTED, marginTop: px(4) }} placeholder="Note (optional)" />
              </div>
              <div className="flex flex-col items-center" style={{ width: px(184), padding: px(6) }}>
                <ET single value={iv.signFor} onChange={(v) => setIv({ signFor: v })} className="text-center" style={{ fontSize: px(7.6) }} />
                <div className="flex items-center" style={{ margin: `${px(5)} 0` }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/quotation-assets/signature.png" alt="" style={{ width: px(51), height: px(50) }} />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/quotation-assets/stamp.png" alt="" style={{ width: px(50), height: px(47), marginLeft: px(14) }} />
                </div>
                <ET single value={iv.signatory} onChange={(v) => setIv({ signatory: v })} className="text-center" style={{ fontSize: px(7.6), fontWeight: 700 }} />
              </div>
            </div>
          </div>
        </Paper>
      )
    }
    if (curPage === "scope")
      return (
        <Paper>
          <TitleEd pg={draft.scope} set={(p) => upd((d) => { Object.assign(d.scope, p) })} />
          <BlocksEditor blocks={draft.scope.blocks} mut={pageMut((d) => d.scope.blocks)} fp="sc" focus={focus} />
        </Paper>
      )
    if (curPage === "client") {
      const cl = draft.client
      const setCl = (p: Partial<QuotationContent["client"]>) => upd((d) => { Object.assign(d.client, p) })
      const box = { flex: 1, border: `1px solid ${HAIR}`, padding: px(9), minHeight: px(119) } as React.CSSProperties
      const sm = { fontSize: px(8.4) } as React.CSSProperties
      return (
        <Paper>
          <TitleEd pg={cl} set={setCl} />
          <BlocksEditor blocks={cl.blocks} mut={pageMut((d) => d.client.blocks)} fp="cl" focus={focus} />
          <label className="mt-4 flex items-center gap-2 text-xs text-slate-500" style={{ fontFamily: "system-ui, sans-serif" }}>
            <Checkbox checked={cl.showSignatures} onCheckedChange={(v) => setCl({ showSignatures: v === true })} /> Signature boxes
          </label>
          {cl.showSignatures && (
            <div className="flex" style={{ gap: px(11), marginTop: px(10) }}>
              <div style={box}>
                <ET single value={cl.providerFor} onChange={(v) => setCl({ providerFor: v })} style={{ fontSize: px(8.8), fontWeight: 700, color: NAVY, marginBottom: px(6) }} />
                <div className="flex items-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/quotation-assets/signature.png" alt="" style={{ width: px(48), height: px(47) }} />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/quotation-assets/stamp.png" alt="" style={{ width: px(48), height: px(45), marginLeft: px(14) }} />
                </div>
                <ET single value={cl.providerName} onChange={(v) => setCl({ providerName: v })} style={{ ...sm, fontWeight: 700, marginTop: px(5) }} />
                <ET single value={cl.providerTitle} onChange={(v) => setCl({ providerTitle: v })} style={sm} />
                <div style={sm}>Date: <Chip>{formatDate(config.date)}</Chip></div>
              </div>
              <div style={box}>
                <ET single value={cl.clientFor} onChange={(v) => setCl({ clientFor: v })} style={{ fontSize: px(8.8), fontWeight: 700, color: NAVY }} />
                <div style={{ borderBottom: `1px solid ${INK}`, marginTop: px(10), width: "80%" }} />
                <div style={{ ...sm, marginTop: 2, color: MUTED }}>Authorized Signatory · Name · Designation · Date</div>
              </div>
            </div>
          )}
        </Paper>
      )
    }
    const ei = Number(curPage.slice(6))
    const ep = draft.extraPages[ei]
    if (!ep) return null
    return (
      <Paper>
        <TitleEd pg={ep} set={(p) => upd((d) => { Object.assign(d.extraPages[ei], p) })} />
        <BlocksEditor blocks={ep.blocks} mut={pageMut((d) => d.extraPages[ei].blocks)} fp={`ex${ei}`} focus={focus} />
      </Paper>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent
        showCloseButton={false}
        onInteractOutside={(e) => e.preventDefault()}
        className="inset-0 top-0 left-0 flex h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 p-0 sm:max-w-none"
      >
        <style>{FONT_CSS}</style>
        {/* Top bar */}
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
          <DialogTitle className="mr-2 text-base">Edit quotation document</DialogTitle>
          <Select value={templateId || "__standard"} onValueChange={loadTemplate}>
            <SelectTrigger className="h-8 w-[240px]"><SelectValue /></SelectTrigger>
            <SelectContent className="z-[70]">
              <SelectItem value="__standard">Standard wording</SelectItem>
              {templates.map((t) => (
                <SelectItem key={t.id} value={t.id}>{t.name}{t.isDefault ? " ★" : ""}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={saveAsNew} disabled={!!busy}>
            {busy === "saveNew" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FilePlus2 className="mr-1 h-4 w-4" />}
            Save as template
          </Button>
          {tpl && (
            <>
              <Button size="sm" variant="outline" onClick={updateTpl} disabled={!!busy || !tplChanged} title={tplChanged ? "" : "No changes from the template"}>
                {busy === "update" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
                Update “{tpl.name}”
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="ghost" disabled={!!busy}>More…</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="z-[70]">
                  <DropdownMenuItem onSelect={toggleDefault}>
                    <Star className="mr-2 h-4 w-4" />{tpl.isDefault ? "Stop using as default" : "Use as default for new quotations"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={renameTpl}>Rename template</DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={deleteTpl}><Trash2 className="mr-2 h-4 w-4" />Delete template</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => { if (confirm("Reset every page to the standard wording?")) { setDraft(defaultContent()); setTemplateId("") } }}>
            <RotateCcw className="mr-1 h-4 w-4" /> Reset
          </Button>
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant={showPreview ? "secondary" : "outline"} onClick={() => setShowPreview((v) => !v)}>
              {showPreview ? <EyeOff className="mr-1 h-4 w-4" /> : <Eye className="mr-1 h-4 w-4" />}
              {showPreview ? "Hide PDF" : "Show PDF"}
            </Button>
            <Button size="sm" variant="ghost" onClick={close}>Cancel</Button>
            <Button size="sm" onClick={apply}>Apply to quotation</Button>
          </div>
        </div>

        {/* Formatting help */}
        <div className="flex flex-wrap items-center gap-1.5 border-b bg-muted/40 px-4 py-1.5 text-xs text-muted-foreground">
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insertText((s) => `**${s || "bold text"}**`)}
            className="inline-flex items-center gap-1 rounded border bg-background px-1.5 py-0.5 hover:text-foreground" title="Bold the selected text">
            <Bold className="h-3 w-3" /> Bold
          </button>
          <span className="ml-1">Insert:</span>
          {(["client", "brand", "trade", "city", "date", "piNo", "duration"] as const).map((t) => (
            <button key={t} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insertText(() => `{${t}}`)}
              className="rounded border bg-background px-1.5 py-0.5 font-mono hover:text-foreground" title={`Filled in from the form`}>
              {`{${t}}`}
            </button>
          ))}
          <span className="ml-2 hidden lg:inline">Click any text to edit · Enter adds a new point · Hover a section for move / insert / delete · Blue boxes come from the form</span>
          {msg && (
            <span className={cn("ml-auto font-medium", msg.kind === "err" ? "text-destructive" : "text-emerald-700")}>{msg.text}</span>
          )}
        </div>

        <div className="flex min-h-0 flex-1">
          {/* Pages */}
          <div className="w-56 shrink-0 space-y-1 overflow-y-auto border-r p-3">
            <p className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Pages</p>
            {visiblePages.map((p) => {
              const hidden = p.hideKey ? draft.hidden[p.hideKey] : false
              const extra = p.key.startsWith("extra-")
              return (
                <div key={p.key} className={cn("group flex items-center gap-1 rounded-md pr-1", curPage === p.key ? "bg-primary/10" : "hover:bg-muted")}>
                  <button type="button" onClick={() => setPage(p.key)} className={cn("min-w-0 flex-1 truncate px-2 py-1.5 text-left text-sm", hidden && "text-muted-foreground line-through")}>
                    {p.label}
                  </button>
                  {p.hideKey && (
                    <button type="button" title={hidden ? "Include this page" : "Leave this page out"} className="text-muted-foreground hover:text-foreground"
                      onClick={() => upd((d) => { d.hidden[p.hideKey!] = !hidden })}>
                      {hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  )}
                  {extra && (
                    <button type="button" title="Delete this page" className="hidden text-muted-foreground hover:text-destructive group-hover:block"
                      onClick={() => {
                        if (!confirm("Delete this page?")) return
                        const i = Number(p.key.slice(6))
                        upd((d) => { d.extraPages.splice(i, 1) })
                        setPage("cover")
                      }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )
            })}
            <button
              type="button"
              className="mt-2 flex w-full items-center gap-1 rounded-md border border-dashed px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                const i = draft.extraPages.length
                upd((d) => { d.extraPages.push({ title: "New page", subtitle: "", blocks: [{ kind: "heading", text: "SECTION" }, { kind: "paragraph", text: "" }] }) })
                setPage(`extra-${i}`)
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Add page
            </button>
            <p className="px-1 pt-3 text-[11px] leading-snug text-muted-foreground">
              Changes stay with this quotation once you apply and save it. Use “Save as template” to reuse them.
            </p>
          </div>

          {/* Paper */}
          <div className="min-w-0 flex-1 overflow-auto bg-slate-100 px-16 py-8">{renderPage()}</div>

          {/* PDF preview */}
          {showPreview && (
            <div className="flex w-[42%] shrink-0 flex-col border-l bg-slate-200">
              <div className="flex items-center gap-2 border-b bg-background px-3 py-1.5 text-xs text-muted-foreground">
                {previewBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {previewBusy ? "Updating PDF…" : "PDF preview · updates as you type"}
                <Button size="sm" variant="ghost" className="ml-auto h-7" onClick={refreshPreview} disabled={previewBusy}>
                  <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
                </Button>
              </div>
              {previewErr ? (
                <p className="p-4 text-sm text-destructive">{previewErr}</p>
              ) : previewUrl ? (
                <iframe title="PDF preview" src={previewUrl} className="min-h-0 flex-1 bg-white" />
              ) : (
                <p className="p-4 text-sm text-muted-foreground">Rendering…</p>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
