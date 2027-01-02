import React from "react"
import path from "path"
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer"
import {
  QUOTATION_PRODUCTS,
  computeQuotation,
  coverName,
  partyAddress,
  formatDate,
  formatInrNumber,
  plainRupees,
  type Computed,
  type QuotationConfig,
} from "@/lib/quotation"
import {
  boldRuns,
  defaultContent,
  fillTokens,
  type Block,
  type QuotationContent,
  type TextPage,
  type Tokens,
} from "@/lib/quotation-content"

// Layout follows the redesigned Buffindia proposal (A4, points).
const NAVY = "#22284c"
const ORANGE = "#d3720f"
const TINT = "#f6f4f0"
const HAIR = "#e2e4e9"
const GRID = "#aeb3c1"
const INK = "#1b1d2a"
const MUTED = "#6b6f80"

const font = (f: string) => path.join(process.cwd(), "public", "fonts", f)
const asset = (...p: string[]) => path.join(process.cwd(), "public", "quotation-assets", ...p)
const KIOSK_IMG = { basic: asset("kiosk-basic.jpg"), advance: asset("kiosk-advance.jpg") }

let fontsReady = false
function registerFonts() {
  if (fontsReady) return
  Font.register({
    family: "Poppins",
    fonts: [
      { src: font("Poppins-Regular.ttf"), fontWeight: 400 },
      { src: font("Poppins-Medium.ttf"), fontWeight: 500 },
      { src: font("Poppins-SemiBold.ttf"), fontWeight: 600 },
      { src: font("Poppins-Bold.ttf"), fontWeight: 700 },
      { src: font("Poppins-Italic.ttf"), fontWeight: 400, fontStyle: "italic" },
    ],
  })
  Font.registerHyphenationCallback((w) => [w])
  fontsReady = true
}

const T = (size: number, color = INK, weight: 400 | 500 | 600 | 700 = 400) => ({
  fontFamily: "Poppins",
  fontSize: size,
  color,
  fontWeight: weight,
})

const PAGE_W = 595.28
const MARGIN = 57
const HEADER_H = 66.4

const s = StyleSheet.create({
  page: { backgroundColor: "#ffffff", paddingTop: 90, paddingBottom: 66, paddingHorizontal: MARGIN },
  header: { position: "absolute", top: 0, left: 0, width: PAGE_W, height: HEADER_H },
  footer: {
    position: "absolute", bottom: 34, left: MARGIN, right: MARGIN, flexDirection: "row",
    justifyContent: "space-between", borderTopWidth: 0.6, borderTopColor: HAIR, paddingTop: 9,
  },
  h1: { ...T(19, NAVY, 700), marginBottom: 2 },
  sub: { ...T(11, MUTED) },
  rule: { width: 51, height: 2.2, backgroundColor: ORANGE, marginTop: 14, marginBottom: 22 },
  p: { ...T(10, INK), lineHeight: 1.5, marginBottom: 8 },
  pb: { ...T(10, INK, 700), lineHeight: 1.5 },
  eyebrow: { ...T(9, ORANGE, 700), marginTop: 10, marginBottom: 6 },
  hl: { flexDirection: "row", alignItems: "center", height: 25, borderBottomWidth: 0.5, borderBottomColor: HAIR },
  hlNo: { ...T(9, ORANGE, 700), width: 31 },
  hlTx: { ...T(10.5, NAVY, 700) },
  secT: { ...T(9, ORANGE, 700), paddingBottom: 5, borderBottomWidth: 0.6, borderBottomColor: HAIR, marginBottom: 8 },
  li: { flexDirection: "row", marginBottom: 3.5 },
  liNo: { ...T(10.2, INK), width: 17 },
  liTx: { ...T(10.2, INK), flex: 1, lineHeight: 1.45 },
  subLi: { flexDirection: "row", marginBottom: 1.5, marginLeft: 17 },
  subNo: { ...T(10.2, INK), width: 20 },
  para: { ...T(10.2, INK), lineHeight: 1.45 },
  dRow: { flexDirection: "row", alignItems: "center", borderBottomWidth: 0.5, borderBottomColor: HAIR },
  dLab: { ...T(8.5, MUTED, 700), width: 91 },
  dVal: { ...T(10, INK), flex: 1, lineHeight: 1.4 },
  kioskCap: { ...T(9.5, ORANGE, 700), marginTop: 7, textAlign: "center" },
  strip: { flexDirection: "row", borderTopWidth: 2, borderTopColor: ORANGE, backgroundColor: TINT, height: 72 },
  stripLab: { ...T(7.8, MUTED, 700), marginBottom: 4 },
  special: {
    flexDirection: "row", alignItems: "center", marginTop: 17, backgroundColor: TINT,
    borderLeftWidth: 2.2, borderLeftColor: ORANGE, minHeight: 40, paddingVertical: 8, paddingHorizontal: 12,
  },
  cell: { ...T(8.2, INK), lineHeight: 1.4 },
  cellB: { ...T(8.2, INK, 700), lineHeight: 1.4 },
  cellM: { ...T(8.2, MUTED), lineHeight: 1.4 },
  th: { ...T(7.8, "#ffffff", 700) },
  sigBox: { flex: 1, borderWidth: 0.7, borderColor: HAIR, padding: 9, height: 119 },
})

function Footer({ dark = false }: { dark?: boolean }) {
  const color = dark ? "#d1d9e6" : MUTED
  return (
    <View fixed style={dark ? { ...s.footer, bottom: 6, borderTopWidth: 0 } : s.footer}>
      <Text style={T(dark ? 6.8 : 7.4, color)}>www.buffindia.com   ·   accounts@buffindia.com</Text>
      <Text style={T(dark ? 6.8 : 7.4, color)} render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
    </View>
  )
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Image fixed src={asset("header.jpg")} style={s.header} />
      {children}
      <Footer />
    </>
  )
}

function Title({ title, sub }: { title: string; sub: string }) {
  return (
    <View>
      <Text style={s.h1}>{title}</Text>
      <Text style={s.sub}>{sub}</Text>
      <View style={s.rule} />
    </View>
  )
}

function Num({ n, children, lh }: { n: string; children: React.ReactNode; lh?: number }) {
  return (
    <View style={s.li} wrap={false}>
      <Text style={s.liNo}>{n}</Text>
      <Text style={lh ? { ...s.liTx, lineHeight: lh } : s.liTx}>{children}</Text>
    </View>
  )
}

// ── Editable text: **bold**, placeholders and generic blocks ─────────────

type Ctx = { t: Tokens }

/** Text with {placeholders} filled and **bold** runs. */
function Rich({ text, ctx }: { text: string; ctx: Ctx }) {
  const runs = boldRuns(fillTokens(text, ctx.t))
  return (
    <>
      {runs.map((r, i) => (r.bold ? <Text key={i} style={{ fontWeight: 700 }}>{r.text}</Text> : r.text))}
    </>
  )
}

function Blocks({ blocks, ctx, cover = false, tight = false }: { blocks: Block[]; ctx: Ctx; cover?: boolean; tight?: boolean }) {
  /** tight: slightly closer lines so the client page and its signatures fit on one page */
  const lh = tight ? { lineHeight: 1.36 } : null
  return (
    <>
      {blocks.map((b, bi) => {
        const next = blocks[bi + 1]
        switch (b.kind) {
          case "heading":
            if (!b.text.trim()) return null
            return cover ? (
              <Text key={bi} style={s.eyebrow} minPresenceAhead={40}>{fillTokens(b.text, ctx.t)}</Text>
            ) : (
              <Text key={bi} style={{ ...s.secT, marginTop: bi === 0 ? 0 : tight ? 10 : 14 }} minPresenceAhead={next?.kind === "steps" ? 120 : 40}>
                {fillTokens(b.text, ctx.t)}
              </Text>
            )
          case "paragraph":
            if (!b.text.trim()) return null
            return (
              <Text key={bi} style={cover ? s.p : { ...s.para, ...lh, marginBottom: 4 }}>
                <Rich text={b.text} ctx={ctx} />
              </Text>
            )
          case "list":
            return (
              <View key={bi}>
                {b.items.map((it, i) => (
                  <View key={i}>
                    <Num n={`${i + 1}.`} lh={tight ? 1.36 : undefined}><Rich text={it.text} ctx={ctx} /></Num>
                    {it.sub.map((sub, j) => (
                      <View key={j} style={s.subLi} wrap={false}>
                        <Text style={s.subNo}>{String.fromCharCode(97 + (j % 26))}.</Text>
                        <Text style={{ ...s.liTx, ...lh }}><Rich text={sub} ctx={ctx} /></Text>
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            )
          case "highlights":
            return (
              <View key={bi} style={{ marginBottom: 14 }}>
                {b.items.map((t, i) => (
                  <View key={i} style={{ ...s.hl, height: undefined, minHeight: 25, paddingVertical: 4 }} wrap={false}>
                    <Text style={s.hlNo}>{String(i + 1).padStart(2, "0")}</Text>
                    <Text style={{ ...s.hlTx, flex: 1 }}><Rich text={t} ctx={ctx} /></Text>
                  </View>
                ))}
              </View>
            )
          case "steps":
            return (
              <View key={bi} wrap={false} style={{ flexDirection: "row", gap: 8.5 }}>
                {b.items.map((st, i) => (
                  <View key={i} style={{ flex: 1, backgroundColor: TINT, borderTopWidth: 2.2, borderTopColor: ORANGE, padding: 9, paddingTop: 7, minHeight: 111 }}>
                    <Text style={T(20, ORANGE, 700)}>{String(i + 1).padStart(2, "0")}</Text>
                    <Text style={{ ...T(10.2, NAVY, 700), marginBottom: 3 }}>{fillTokens(st.title, ctx.t)}</Text>
                    <Text style={{ ...T(8.6, MUTED), lineHeight: 1.45 }}><Rich text={st.text} ctx={ctx} /></Text>
                  </View>
                ))}
              </View>
            )
        }
      })}
    </>
  )
}

const lines = (v: string) => v.split(/\r?\n/).filter((l) => l.trim())

// ── 1. Cover letter ──────────────────────────────────────────────────────

function Cover({ c, ct, ctx }: { c: QuotationConfig; ct: QuotationContent; ctx: Ctx }) {
  const cv = ct.cover
  return (
    <Page size="A4" style={{ ...s.page, paddingTop: 92 }}>
      <Frame>
        <Text style={{ ...s.p, marginBottom: 16 }}>Date: {formatDate(c.date)}</Text>
        <Text style={{ ...s.p, marginBottom: 0 }}>To</Text>
        <Text style={s.pb}>{coverName(c)}</Text>
        {c.city ? <Text style={s.pb}>{c.city}</Text> : null}
        {cv.subject.trim() ? (
          <Text style={{ ...T(10, NAVY, 700), marginTop: 16, marginBottom: 16 }}>{fillTokens(cv.subject, ctx.t)}</Text>
        ) : (
          <View style={{ height: 16 }} />
        )}
        <Blocks blocks={cv.blocks} ctx={ctx} cover />
        <View wrap={false}>
          {cv.signoff.trim() ? <Text style={{ ...s.p, marginTop: 10, marginBottom: 4 }}>{fillTokens(cv.signoff, ctx.t)}</Text> : null}
          {cv.showSignature && <Image src={asset("signature.png")} style={{ width: 56, height: 55, marginBottom: 4 }} />}
          {cv.signerName.trim() ? <Text style={s.pb}>{fillTokens(cv.signerName, ctx.t)}</Text> : null}
          {lines(cv.signerLines).map((l, i) => (
            <Text key={i} style={{ ...s.p, marginBottom: 0 }}>{fillTokens(l, ctx.t)}</Text>
          ))}
        </View>
      </Frame>
    </Page>
  )
}

/** Largest size up to `max` at which bold text stays on one line in `width` (Poppins Bold glyph widths, rounded up). */
function fitSize(text: string, width: number, max: number): number {
  const em = [...text].reduce((w, ch) => w + (/[,.\s]/.test(ch) ? 0.3 : ch === "-" ? 0.45 : 0.67), 0)
  return Math.min(max, Math.floor((width / em) * 10) / 10)
}

// ── 2. Proposed commercials ──────────────────────────────────────────────

const STRIP_W = 481 // page width less the side margins

function Commercials({ c, k, ct, ctx }: { c: QuotationConfig; k: Computed; ct: QuotationContent; ctx: Ctx }) {
  const auto =
    k.singleType && k.singleType !== "Combo"
      ? `Annual AMC with Disposal Units on Rent (For ${k.singleType} Kiosk)`
      : "Annual AMC with Disposal Units on Rent"
  const sub = ct.commercials.subtitle.trim() ? fillTokens(ct.commercials.subtitle, ctx.t) : auto
  const showAdv = k.advanceUnits > 0
  const showBasic = k.basicUnits > 0 || !showAdv
  const both = showAdv && showBasic
  const rows: [string, string][] = [
    ["Company Name", c.clientName],
    ["Location", c.city || "—"],
    ["Kiosk Type", k.kioskLabel],
    ["Basic Kiosk", String(k.basicUnits)],
    ["Advance Kiosk", String(k.advanceUnits)],
    ["Total Units", String(k.totalUnits)],
    ["Service Duration", k.durationLabel],
  ]
  // A discount takes the place of an unused surcharge; with both there are six narrower cells.
  const six = k.discount > 0 && k.surcharge > 0
  const strip: [string, string, number][] = [
    ["Total Cost", `₹${plainRupees(k.totalCost)}`, six ? 75 : 88],
    ...((k.discount > 0 ? [["Discount", `-₹${plainRupees(k.discount)}`, six ? 75 : 82]] : []) as [string, string, number][]),
    ...((k.surcharge > 0 || !k.discount ? [["Surcharge", `₹${plainRupees(k.surcharge)}`, six ? 66 : 82]] : []) as [string, string, number][]),
    [k.taxType === "SEZ" ? "GST (SEZ 0%)" : "GST (18%)", `₹${plainRupees(k.igst)}`, six ? 72 : 88],
    ["Total Amount", `₹${plainRupees(k.grandTotal)}`, six ? 108 : 133],
    ["Complimentary", `₹${plainRupees(k.complimentary)}`, 0],
  ]
  const panelW = both ? 260 : 226
  const rowH = both ? 38 : 44
  return (
    <Page size="A4" style={s.page}>
      <Frame>
        <Title title={fillTokens(ct.commercials.title, ctx.t)} sub={sub} />
        <View style={{ flexDirection: "row", gap: both ? 17 : 29 }}>
          <View style={{ width: panelW, alignSelf: "flex-start", backgroundColor: TINT, padding: 7, paddingTop: 10, paddingBottom: 9, flexDirection: "row", justifyContent: "center", gap: 14 }}>
            {showBasic && (
              <View style={{ width: both ? 133 : 213 }}>
                <Image src={KIOSK_IMG.basic} style={both ? { width: 133, height: 177 } : { width: 213, height: 284 }} />
                <Text style={s.kioskCap}>Basic Kiosk</Text>
              </View>
            )}
            {showAdv && (
              <View style={{ width: both ? 99 : 160 }}>
                <Image src={KIOSK_IMG.advance} style={both ? { width: 99, height: 177 } : { width: 160, height: 284 }} />
                <Text style={s.kioskCap}>Advance Kiosk</Text>
              </View>
            )}
          </View>
          <View style={{ flex: 1, borderTopWidth: 0.5, borderTopColor: HAIR }}>
            {rows.map(([l, v]) => (
              <View key={l} style={{ ...s.dRow, minHeight: rowH, paddingVertical: 6 }}>
                <Text style={s.dLab}>{l}</Text>
                <Text style={s.dVal}>{v}</Text>
              </View>
            ))}
          </View>
        </View>
        <View style={{ ...s.strip, marginTop: both ? 37 : 52 }} wrap={false}>
          {strip.map(([l, v, w], i) => {
            const hi = i === strip.length - 2
            const pad = six ? 6 : 10
            const cellW = w || STRIP_W - strip.reduce((sum, cell) => sum + cell[2], 0)
            return (
              <View
                key={l}
                style={{
                  ...(w ? { width: w } : { flex: 1 }),
                  paddingTop: 14,
                  paddingHorizontal: pad,
                  backgroundColor: hi ? NAVY : TINT,
                  borderRightWidth: i < strip.length - 3 ? 0.5 : 0,
                  borderRightColor: HAIR,
                }}
              >
                <Text style={{ ...s.stripLab, color: hi ? "#c9ccdc" : MUTED }}>{l}</Text>
                <Text style={T(fitSize(v, cellW - pad * 2, six ? (hi ? 13 : 10.5) : hi ? 18 : 16), hi ? "#ffffff" : NAVY, 700)}>{v}</Text>
              </View>
            )
          })}
        </View>
        <View style={s.special} wrap={false}>
          <Text style={{ ...T(8, ORANGE, 700), width: 136 }}>{ct.commercials.specialLabel}</Text>
          <Text style={{ ...T(10, INK), flex: 1 }}>{c.specialConditions || "—"}</Text>
        </View>
      </Frame>
    </Page>
  )
}

// ── 3. Kraft Reborn complimentary products ───────────────────────────────

function Complimentary({ c }: { c: QuotationConfig }) {
  const items = QUOTATION_PRODUCTS.filter((p) => c.complimentaryProducts.includes(p.slug))
  const cols = 4
  const rowsN = Math.max(1, Math.ceil(items.length / cols))
  const gap = 6.5
  const cardW = (537 - gap * (cols - 1)) / cols
  const cardH = Math.min(136, (421 - gap * (rowsN - 1)) / rowsN)
  return (
    <Page size="A4" style={{ position: "relative" }}>
      <Image src={asset("kraft-reborn-bg.jpg")} style={{ position: "absolute", top: 0, left: 0, width: PAGE_W, height: 841 }} />
      <View style={{ position: "absolute", top: 190, left: 30, width: 537, flexDirection: "row", flexWrap: "wrap", gap }}>
        {items.map((p) => (
          <View
            key={p.slug}
            style={{
              width: cardW, height: cardH, backgroundColor: "#fbfbfb", borderWidth: 0.8, borderColor: "#e3e3e3",
              borderRadius: 5, alignItems: "center", justifyContent: "space-between", paddingTop: 8, paddingBottom: 10, paddingHorizontal: 6,
            }}
          >
            <Image src={asset("products", `${p.slug}.png`)} style={{ width: cardW - 22, height: cardH - 50, objectFit: "contain" }} />
            <Text style={{ ...T(9.4, INK, 500), textAlign: "center", lineHeight: 1.25 }}>{p.name}</Text>
          </View>
        ))}
      </View>
      <Text style={{ position: "absolute", top: 711, left: 0, width: PAGE_W, textAlign: "center", ...T(9.4, NAVY, 500) }}>
        For more products, visit <Text style={T(9.4, ORANGE, 700)}>kraftreborn.com</Text>
      </Text>
      <Footer dark />
    </Page>
  )
}

// ── 4. Proforma invoice ──────────────────────────────────────────────────

type Col = { key: string; label: string; w: number; right?: boolean }

function invoiceCols(cgst: boolean): Col[] {
  return cgst
    ? [
        { key: "no", label: "No.", w: 26 }, { key: "img", label: "Image", w: 60 }, { key: "item", label: "Item & Description", w: 134 },
        { key: "hsn", label: "HSN / SAC", w: 50 }, { key: "qty", label: "Qty", w: 28, right: true }, { key: "rate", label: "Rate (₹)", w: 62, right: true },
        { key: "cgst", label: "CGST 9%", w: 53, right: true }, { key: "sgst", label: "SGST 9%", w: 53, right: true }, { key: "amt", label: "Amount (₹)", w: 73, right: true },
      ]
    : [
        { key: "no", label: "No.", w: 32 }, { key: "img", label: "Image", w: 76 }, { key: "item", label: "Item & Description", w: 152 },
        { key: "hsn", label: "HSN / SAC", w: 63 }, { key: "qty", label: "Qty", w: 35, right: true }, { key: "rate", label: "Rate (₹)", w: 67, right: true },
        { key: "igst", label: "IGST", w: 44, right: true }, { key: "amt", label: "Amount (₹)", w: 70, right: true },
      ]
}

const box = { borderWidth: 0.7, borderColor: GRID }
const vLine = { borderRightWidth: 0.5, borderRightColor: GRID }

function Party({ p }: { p: QuotationConfig["bill"] }) {
  return (
    <View style={{ paddingHorizontal: 6, paddingVertical: 5 }}>
      <Text style={s.cellB}>{p.name}</Text>
      <Text style={s.cellM}>{partyAddress(p)}</Text>
      {p.gstin ? <Text style={s.cellM}>GSTIN : {p.gstin}</Text> : null}
    </View>
  )
}

function Invoice({ c, k, ct, ctx }: { c: QuotationConfig; k: Computed; ct: QuotationContent; ctx: Ctx }) {
  const iv = ct.invoice
  const cgst = k.taxType === "CGST_SGST"
  const cols = invoiceCols(cgst)
  // Several lines: smaller kiosk photos so the whole invoice fits on one page.
  const compact = k.lines.length > 1
  const tight = k.lines.length > 2
  const lh = compact ? 1.28 : 1.4
  const meta: [string, string, boolean][] = [
    ["PI No.", c.piNo, true],
    ["Date", formatDate(c.date), false],
    ["Valid till", formatDate(k.validTill), false],
  ]
  const cellPad = { paddingHorizontal: 5, paddingVertical: 4 }
  const lineCell = (key: string, l: Computed["lines"][number]) => {
    switch (key) {
      case "no":
        return <Text style={s.cell}>{l.no}</Text>
      case "img":
        return (
          <View style={{ flexDirection: "row", justifyContent: "center", gap: 3 }}>
            {l.images.map((im) => (
              <Image
                key={im}
                src={KIOSK_IMG[im]}
                style={{ width: l.images.length > 1 ? 26 : tight ? 32 : compact ? 40 : 54, height: l.images.length > 1 ? 40 : tight ? 43 : compact ? 53 : 71, objectFit: "contain" }}
              />
            ))}
          </View>
        )
      case "item":
        return (
          <View>
            <Text style={{ ...s.cellB, lineHeight: lh }}>{l.name}</Text>
            {l.description.map((d, i) => (
              <Text key={i} style={{ ...s.cellM, lineHeight: lh }}>{d}</Text>
            ))}
            {l.discount > 0 && (
              <Text style={{ ...s.cellM, lineHeight: lh, color: INK }}>{l.discountLabel}: - ₹{plainRupees(l.discount)}</Text>
            )}
            {l.notes.map((n, i) => (
              <Text key={`n${i}`} style={{ ...s.cellM, lineHeight: lh, fontStyle: "italic", color: INK }}>{i === 0 ? "Note: " : ""}{n}</Text>
            ))}
          </View>
        )
      case "hsn":
        return <Text style={s.cell}>{l.sac}</Text>
      case "qty":
        return <Text style={{ ...s.cell, textAlign: "right" }}>{l.qty}</Text>
      case "rate":
        return <Text style={{ ...s.cell, textAlign: "right" }}>{formatInrNumber(l.rate)}</Text>
      case "igst":
        return <Text style={{ ...s.cell, textAlign: "right" }}>{(k.gstRate * 100).toFixed(2)}%</Text>
      case "cgst":
        return <Text style={{ ...s.cell, fontSize: 7.8, textAlign: "right" }}>{formatInrNumber(l.cgst)}</Text>
      case "sgst":
        return <Text style={{ ...s.cell, fontSize: 7.8, textAlign: "right" }}>{formatInrNumber(l.sgst)}</Text>
      default:
        return <Text style={{ ...T(8.2, NAVY, 700), textAlign: "right" }}>{formatInrNumber(l.amount)}</Text>
    }
  }
  const totals: [string, string][] = [
    ...((k.discount > 0 || k.surcharge > 0 ? [["Sub Total (₹)", formatInrNumber(k.totalCost)]] : []) as [string, string][]),
    ...((k.discount > 0 ? [["Less Discount (₹)", `- ${formatInrNumber(k.discount)}`]] : []) as [string, string][]),
    ...((k.surcharge > 0 ? [["Add Surcharge (₹)", formatInrNumber(k.surcharge)]] : []) as [string, string][]),
    ["Total Amount before Tax (₹)", formatInrNumber(k.taxable)],
    ...(cgst
      ? ([["Add CGST 9% (₹)", formatInrNumber(k.cgst)], ["Add SGST 9% (₹)", formatInrNumber(k.sgst)]] as [string, string][])
      : ([[k.taxType === "SEZ" ? "IGST – SEZ zero-rated (₹)" : "Add IGST (₹)", formatInrNumber(k.igst)]] as [string, string][])),
  ]
  const bankW = [127, 174, 143, 95]
  return (
    <Page size="A4" style={{ ...s.page, paddingHorizontal: 28, paddingTop: 92, paddingBottom: 52 }}>
      <Frame>
        <View wrap={false}>
          <View style={{ backgroundColor: NAVY, height: 32, alignItems: "center", justifyContent: "center" }}>
            <Text style={T(12, "#ffffff", 700)}>{iv.title}</Text>
          </View>
          <View style={{ ...box, borderTopWidth: 0, flexDirection: "row" }}>
            <View style={{ flex: 1, paddingHorizontal: 6, paddingVertical: 6 }}>
              <Text style={{ ...T(9, NAVY, 700), marginBottom: 2 }}>{iv.seller}</Text>
              {lines(iv.sellerLines).map((l, i) => (
                <Text key={i} style={s.cellM}>{l}</Text>
              ))}
            </View>
            <View style={{ width: 196, borderLeftWidth: 0.5, borderLeftColor: GRID }}>
              {meta.map(([l, v, b], i) => (
                <View key={l} style={{ flexDirection: "row", height: 21.7, borderTopWidth: i ? 0.5 : 0, borderTopColor: GRID }}>
                  <View style={{ width: 69, justifyContent: "center", paddingLeft: 6 }}>
                    <Text style={s.cellM}>{l}</Text>
                  </View>
                  <View style={{ flex: 1, justifyContent: "center", borderLeftWidth: 0.5, borderLeftColor: GRID, paddingLeft: 6 }}>
                    <Text style={b ? s.cellB : s.cell}>{v}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={{ ...box, marginTop: 7 }} wrap={false}>
          <View style={{ flexDirection: "row", backgroundColor: TINT, borderBottomWidth: 0.5, borderBottomColor: GRID, height: 21 }}>
            <View style={{ flex: 1, justifyContent: "center", paddingLeft: 6, ...vLine }}>
              <Text style={T(7.8, NAVY, 700)}>Billing Address</Text>
            </View>
            <View style={{ flex: 1, justifyContent: "center", paddingLeft: 6 }}>
              <Text style={T(7.8, NAVY, 700)}>Shipping Address</Text>
            </View>
          </View>
          <View style={{ flexDirection: "row" }}>
            <View style={{ flex: 1, ...vLine }}>
              <Party p={c.bill} />
            </View>
            <View style={{ flex: 1 }}>
              <Party p={c.ship} />
            </View>
          </View>
        </View>

        <View style={{ ...box, marginTop: 7, borderBottomWidth: 0 }}>
          <View fixed style={{ flexDirection: "row", backgroundColor: NAVY, minHeight: 23 }}>
            {cols.map((col, i) => (
              <View
                key={col.key}
                style={{ width: col.w, justifyContent: "center", ...cellPad, borderRightWidth: i < cols.length - 1 ? 0.5 : 0, borderRightColor: "#494f77" }}
              >
                <Text style={{ ...s.th, textAlign: col.right ? "right" : "left" }}>{col.label}</Text>
              </View>
            ))}
          </View>
          {k.lines.map((l) => (
            <View
              key={l.no}
              wrap={false}
              style={{ flexDirection: "row", borderBottomWidth: 0.7, borderBottomColor: GRID, minHeight: l.images.length ? (tight ? 50 : compact ? 58 : 93) : 26 }}
            >
              {cols.map((col, i) => (
                <View key={col.key} style={{ width: col.w, ...cellPad, paddingTop: 5, borderRightWidth: i < cols.length - 1 ? 0.5 : 0, borderRightColor: GRID }}>
                  {lineCell(col.key, l)}
                </View>
              ))}
            </View>
          ))}
        </View>

        {/* Each block below stays whole but can move to the next page on its own,
            so a long item list never leaves a half-empty page. */}
        <View>
          <View wrap={false} style={{ ...box, marginTop: 7, flexDirection: "row" }}>
            <View style={{ flex: 1, paddingHorizontal: 6, paddingVertical: 7 }}>
              <Text style={s.cellM}>Total PI Amount in Words :</Text>
              <Text style={{ ...T(9, NAVY, 700), marginTop: 4, lineHeight: 1.35 }}>{k.words}</Text>
              {k.taxType === "SEZ" && (
                <Text style={{ ...s.cellM, marginTop: 4 }}>Supply to Special Economic Zone (SEZ) - zero-rated, IGST 0%.</Text>
              )}
            </View>
            <View style={{ width: 273, borderLeftWidth: 0.5, borderLeftColor: GRID }}>
              {totals.map(([l, v]) => (
                <View key={l} style={{ flexDirection: "row", height: 21, borderBottomWidth: 0.5, borderBottomColor: GRID }}>
                  <View style={{ width: 153, justifyContent: "center", paddingLeft: 6, ...vLine }}>
                    <Text style={s.cellM}>{l}</Text>
                  </View>
                  <View style={{ flex: 1, justifyContent: "center", alignItems: "flex-end", paddingRight: 6 }}>
                    <Text style={s.cell}>{v}</Text>
                  </View>
                </View>
              ))}
              <View style={{ flexDirection: "row", height: 28, backgroundColor: NAVY }}>
                <View style={{ width: 153, justifyContent: "center", paddingLeft: 6, borderRightWidth: 0.5, borderRightColor: "#494f77" }}>
                  <Text style={T(8.6, "#ffffff", 700)}>Grand Total (₹)</Text>
                </View>
                <View style={{ flex: 1, justifyContent: "center", alignItems: "flex-end", paddingRight: 6 }}>
                  <Text style={T(9.4, "#ffffff", 700)}>{formatInrNumber(k.grandTotal)}</Text>
                </View>
              </View>
            </View>
          </View>

          <View wrap={false}>
          <Text style={{ ...s.cellB, marginTop: 8, marginBottom: 4 }}>Bank Details :</Text>
          <View style={box}>
            {[
              { bg: TINT, st: T(7.8, NAVY, 700), vals: ["Bank Name", "Branch", "Account No.", "IFSC"] },
              { bg: "#ffffff", st: s.cell, vals: [iv.bankName, iv.bankBranch, iv.bankAccount, iv.bankIfsc] },
            ].map((r, ri) => (
              <View key={ri} style={{ flexDirection: "row", backgroundColor: r.bg, height: 21, borderTopWidth: ri ? 0.5 : 0, borderTopColor: GRID }}>
                {r.vals.map((v, i) => (
                  <View key={i} style={{ width: bankW[i], justifyContent: "center", paddingLeft: 6, borderRightWidth: i < 3 ? 0.5 : 0, borderRightColor: GRID }}>
                    <Text style={r.st}>{v}</Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
          </View>

          <View wrap={false} style={{ ...box, marginTop: 7, flexDirection: "row", minHeight: 24 }}>
            <View style={{ width: 184, backgroundColor: TINT, justifyContent: "center", paddingLeft: 6, ...vLine }}>
              <Text style={T(7.8, NAVY, 700)}>{iv.specialLabel}</Text>
            </View>
            <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 6, paddingVertical: 4 }}>
              <Text style={s.cell}>{c.specialConditions || "—"}</Text>
            </View>
          </View>

          <View wrap={false} style={{ ...box, marginTop: 7, flexDirection: "row" }}>
            <View style={{ flex: 1, padding: 6, ...vLine }}>
              <Text style={{ ...s.cellB, marginBottom: 4 }}>{iv.termsTitle}</Text>
              {iv.terms.filter((t) => t.trim()).map((t, i) => (
                <Text key={i} style={T(7.6, MUTED)}>•  <Rich text={t} ctx={ctx} /></Text>
              ))}
              {iv.termsNote.trim() ? <Text style={{ ...T(7.6, MUTED), marginTop: 4 }}>{fillTokens(iv.termsNote, ctx.t)}</Text> : null}
            </View>
            <View style={{ width: 184, padding: 6, alignItems: "center" }}>
              <Text style={{ ...T(7.6, INK), textAlign: "center" }}>{iv.signFor}</Text>
              <View style={{ flexDirection: "row", alignItems: "center", marginVertical: 5 }}>
                <Image src={asset("signature.png")} style={{ width: 51, height: 50 }} />
                <Image src={asset("stamp.png")} style={{ width: 50, height: 47, marginLeft: 14 }} />
              </View>
              <Text style={T(7.6, INK, 700)}>{iv.signatory}</Text>
            </View>
          </View>
        </View>
      </Frame>
    </Page>
  )
}

// ── 5. Scope, 6. Client responsibilities, extra pages ────────────────────

function TextPageView({ pg, ctx, children, tight = false }: { pg: TextPage; ctx: Ctx; children?: React.ReactNode; tight?: boolean }) {
  return (
    <Page size="A4" style={s.page}>
      <Frame>
        <Title title={fillTokens(pg.title, ctx.t)} sub={fillTokens(pg.subtitle, ctx.t)} />
        <Blocks blocks={pg.blocks} ctx={ctx} tight={tight} />
        {children}
      </Frame>
    </Page>
  )
}

function ClientPage({ c, ct, ctx }: { c: QuotationConfig; ct: QuotationContent; ctx: Ctx }) {
  const cl = ct.client
  const line = (label: string) => (
    <View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: 5 }}>
      <Text style={{ ...T(8.4, INK), width: 68 }}>{label}</Text>
      <View style={{ flex: 1, borderBottomWidth: 0.5, borderBottomColor: MUTED, marginBottom: 2 }} />
    </View>
  )
  return (
    <TextPageView pg={cl} ctx={ctx} tight={cl.showSignatures}>
      {cl.showSignatures && (
        <View wrap={false} style={{ flexDirection: "row", gap: 11, marginTop: 14 }}>
          <View style={s.sigBox}>
            <Text style={{ ...T(8.8, NAVY, 700), marginBottom: 6 }}>{fillTokens(cl.providerFor, ctx.t)}</Text>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Image src={asset("signature.png")} style={{ width: 48, height: 47 }} />
              <Image src={asset("stamp.png")} style={{ width: 48, height: 45, marginLeft: 14 }} />
            </View>
            <Text style={{ ...T(8.4, INK, 700), marginTop: 5 }}>{fillTokens(cl.providerName, ctx.t)}</Text>
            <Text style={T(8.4, INK)}>{fillTokens(cl.providerTitle, ctx.t)}</Text>
            <Text style={T(8.4, INK)}>Date: {formatDate(c.date)}</Text>
          </View>
          <View style={s.sigBox}>
            <Text style={{ ...T(8.8, NAVY, 700), width: 185 }}>{fillTokens(cl.clientFor, ctx.t)}</Text>
            <View style={{ width: 185, borderBottomWidth: 0.6, borderBottomColor: INK, marginTop: 10 }} />
            <Text style={{ ...T(8.4, INK), marginTop: 2 }}>Authorized Signatory</Text>
            <View style={{ width: 185 }}>
              {line("Name:")}
              {line("Designation:")}
              {line("Date:")}
            </View>
          </View>
        </View>
      )}
    </TextPageView>
  )
}

export function quotationTokens(c: QuotationConfig): Tokens {
  return {
    client: c.clientName,
    brand: c.brandName || c.clientName,
    trade: c.tradeName,
    city: c.city,
    date: formatDate(c.date),
    piNo: c.piNo,
    duration: computeQuotation(c).durationLabel.toLowerCase(),
  }
}

export function QuotationDocument({ config }: { config: QuotationConfig }) {
  registerFonts()
  const k = computeQuotation(config)
  if (!config.ship.name && !config.ship.address) config = { ...config, ship: config.bill }
  const ct = config.content ?? defaultContent()
  const ctx: Ctx = { t: quotationTokens(config) }
  return (
    <Document title={`Buffindia Proposal - ${config.clientName}`} author="Buffindia Receptacles Private Limited">
      <Cover c={config} ct={ct} ctx={ctx} />
      <Commercials c={config} k={k} ct={ct} ctx={ctx} />
      {config.complimentaryProducts.length > 0 && !ct.hidden.complimentary && <Complimentary c={config} />}
      <Invoice c={config} k={k} ct={ct} ctx={ctx} />
      {!ct.hidden.scope && <TextPageView pg={ct.scope} ctx={ctx} />}
      {!ct.hidden.client && <ClientPage c={config} ct={ct} ctx={ctx} />}
      {ct.extraPages.map((pg, i) => (
        <TextPageView key={i} pg={pg} ctx={ctx} />
      ))}
    </Document>
  )
}
