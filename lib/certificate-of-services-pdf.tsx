import React from "react"
import path from "path"
import { Circle, Document, Ellipse, Font, G, Image, Link, Page, Rect, Svg, Text, View } from "@react-pdf/renderer"

/**
 * Clean Environmental Partnership Certificate (portrait).
 *
 * A fully vector rebuild of the approved design (Certificate_B_Clean_Environmental_Partnership.pdf):
 * every text, rule, box, the rosette border and the certification badges are drawn as vectors at the
 * exact coordinates of the original, so the certificate stays sharp at any zoom or print size.
 * Only the Buffindia logo (~780 dpi) and the signature are images, extracted losslessly from the design.
 */

const font = (f: string) => path.join(process.cwd(), "public", "fonts", f)
const asset = (f: string) => path.join(process.cwd(), "public", "report-assets", "certificate", f)

let fontsReady = false
function registerFonts() {
  if (fontsReady) return
  Font.register({
    family: "Crimson Text",
    fonts: [
      { src: font("CrimsonText-Regular.ttf"), fontWeight: 400 },
      { src: font("CrimsonText-SemiBold.ttf"), fontWeight: 600 },
      { src: font("CrimsonText-Bold.ttf"), fontWeight: 700 },
    ],
  })
  Font.register({
    family: "Libre Baskerville",
    fonts: [
      { src: font("LibreBaskerville-Regular.ttf"), fontWeight: 400 },
      { src: font("LibreBaskerville-Bold.ttf"), fontWeight: 700 },
    ],
  })
  Font.registerHyphenationCallback((w) => [w])
  fontsReady = true
}

// Page size of the original design (CSS 794 × 1123 px).
const W = 595.92
const H = 841.92
const CX = 297.75
const INK = "#111111"
const BLACK = "#000000"
const GREY = "#444444"

type Fam = "C" | "L"
const FAMILY: Record<Fam, string> = { C: "Crimson Text", L: "Libre Baskerville" }
/** Ascender (em) — distance from the top of the line box to the baseline. */
const ASC: Record<Fam, number> = { C: 972 / 1024, L: 0.97 }

// [text, family, weight, size, colour, x (left), baseline y, letter-spacing]
type Span = [string, Fam, 400 | 600 | 700, number, string, number, number, number]
const STATIC_TEXT: Span[] = [
  ["Clean Environmental", "C", 700, 42.0, INK, 104.26, 129.0, -0.236],
  ["Partnership Certificate", "C", 600, 30.0, INK, 156.91, 168.0, 0],
  ["This certificate confirms that", "C", 400, 15.0, INK, 207.89, 195.0, 0.35],
  ["is an esteemed partner of Buffindia Receptacles Pvt. Ltd. for responsible cigarette waste", "C", 400, 13.125, INK, 74.78, 321.75, 0],
  ["management and contributing to a cleaner, healthier and more sustainable environment.", "C", 400, 13.125, INK, 71.09, 340.5, 0],
  ["This partnership supports the circular economy and drives measurable environmental and", "C", 400, 13.125, INK, 67.14, 359.25, 0],
  ["social impact.", "C", 400, 13.125, INK, 262.97, 378.0, 0],
  ["YOUR IMPACT WITH BUFFINDIA", "C", 700, 12.75, INK, 166.98, 401.25, 2.765],
  ["Cigarette waste collected", "L", 400, 8.25, INK, 121.89, 454.5, 0.478],
  ["Cigarette butts collected", "L", 400, 8.25, INK, 358.0, 454.5, 0.491],
  ["Microplastic recycled", "L", 400, 8.25, INK, 129.66, 504.0, 0.477],
  ["Recycled into sustainable products", "L", 400, 8.25, INK, 333.7, 504.0, 0.485],
  ["YOUR CERTIFICATIONS", "C", 700, 12.75, INK, 203.67, 531.0, 2.82],
  ["Quality", "L", 400, 7.125, "#333333", 107.95, 600.75, 0],
  ["Management System", "L", 400, 7.125, "#333333", 83.27, 610.5, 0],
  ["ISO 14001:2015", "L", 400, 7.125, "#333333", 211.17, 600.75, 0],
  ["Environmental Management", "L", 400, 7.125, "#333333", 186.33, 610.5, 0],
  ["System", "L", 400, 7.125, "#333333", 225.77, 620.25, 0],
  ["Occupational Health & Safety", "L", 400, 7.125, "#333333", 302.25, 600.75, 0],
  ["Management System", "L", 400, 7.125, "#333333", 318.02, 610.5, 0],
  ["GRS Certificate No.", "L", 400, 7.125, "#333333", 438.43, 600.75, 0],
  ["ACL25050801", "L", 400, 7.125, "#333333", 448.05, 610.5, 0],
  ["Scan to verify", "L", 400, 7.875, "#333333", 266.74, 695.25, 0.442],
  ["Date of Issue", "C", 600, 12.75, INK, 123.81, 781.5, 0],
  ["KETAN PRAJAPATI", "C", 700, 12.75, INK, 380.34, 780.75, 0.5],
  ["Founder & CEO, Buffindia Receptacles Pvt. Ltd.", "L", 400, 7.5, GREY, 347.77, 794.25, 0],
]

// Filled rules [x0, y0, x1, y1, colour]
const RULES: [number, number, number, number, string][] = [
  [273.75, 261.0, 321.75, 261.75, "#8e8e8e"], // divider under the company name
  [63.0, 414.75, 532.5, 415.5, INK], // impact table top
  [63.0, 513.0, 532.5, 513.75, INK], // impact table bottom
  [63.0, 463.5, 532.5, 464.25, "#bdbdbd"], // middle row line
  [297.0, 415.5, 297.75, 513.0, "#bdbdbd"], // column divider
  [63.0, 764.25, 250.5, 765.0, INK], // date line
  [345.0, 763.5, 532.5, 764.25, INK], // signature line
]

// Advance widths (per 1000 em) for ASCII 32..126 — used to auto-fit long names/values.
const CRIMSON_BOLD = [204,188,315,462,453,645,685,195,302,302,406,520,214,317,199,415,503,374,464,445,480,438,449,459,453,442,197,210,453,518,456,342,763,703,591,623,707,584,540,688,710,338,361,703,584,886,759,687,559,713,666,472,649,716,712,1068,750,653,620,303,403,303,379,517,241,475,551,441,541,450,371,474,577,319,298,605,326,867,591,511,554,504,454,383,356,585,583,859,591,531,420,320,152,320,557]
const CRIMSON_SEMI = [204,174,313,461,446,630,665,196,274,275,405,519,208,316,187,406,493,371,493,493,493,493,493,493,493,493,186,210,453,516,455,318,763,719,572,624,691,570,525,686,691,315,354,689,570,892,735,677,533,727,669,480,648,716,698,1053,734,642,607,269,399,270,379,571,241,441,513,425,508,426,341,466,564,276,268,582,288,824,570,495,527,505,420,369,342,542,547,796,553,500,421,283,142,282,508]
const LIBRE_BOLD = [266,311,392,702,644,712,891,213,343,343,492,560,262,457,260,477,755,436,651,637,664,595,674,516,635,674,284,295,593,618,593,403,1061,809,797,823,919,764,689,876,945,429,407,822,755,1145,940,943,717,949,815,663,827,880,805,1227,848,760,797,392,477,392,492,730,299,574,674,564,694,585,443,610,714,361,331,664,355,1106,727,660,697,674,498,466,382,709,624,891,648,646,568,354,295,354,562]

function measure(table: number[], text: string, size: number, letterSpacing = 0) {
  let w = 0
  let n = 0
  for (const ch of text) {
    const c = ch.codePointAt(0)!
    w += c >= 32 && c < 127 ? table[c - 32] : 600
    n++
  }
  return (w * size) / 1000 + letterSpacing * n
}

/** Text placed by its left edge and baseline, like the original design. */
function At({ text, fam, weight, size, color, x, baseline, ls = 0 }: {
  text: string; fam: Fam; weight: 400 | 600 | 700; size: number; color: string; x: number; baseline: number; ls?: number
}) {
  return (
    <Text
      style={{
        position: "absolute",
        left: x,
        top: baseline - ASC[fam] * size,
        width: W - x,
        fontFamily: FAMILY[fam],
        fontWeight: weight,
        fontSize: size,
        color,
        letterSpacing: ls || undefined,
      }}
    >
      {text}
    </Text>
  )
}

/** Text centred on `cx`, placed by baseline. */
function Centered({ text, fam, weight, size, color, cx, baseline, width, ls = 0, lineHeight }: {
  text: string; fam: Fam; weight: 400 | 600 | 700; size: number; color: string; cx: number; baseline: number; width: number; ls?: number; lineHeight?: number
}) {
  return (
    <Text
      style={{
        position: "absolute",
        left: cx - width / 2 + ls / 2,
        top: baseline - ASC[fam] * size,
        width,
        textAlign: "center",
        fontFamily: FAMILY[fam],
        fontWeight: weight,
        fontSize: size,
        color,
        letterSpacing: ls || undefined,
        lineHeight,
      }}
    >
      {text}
    </Text>
  )
}

/* ─── Rosette border (vector) ───────────────────────────────────────────── */

const ROSETTE_STROKE = "#a3a3a3"
const BAND = 11.45 // centre of the 22.9 pt border band

function Rosette({ cx, cy }: { cx: number; cy: number }) {
  const petals = [0, 45, 90, 135, 180, 225, 270, 315]
  return (
    <G>
      {[0, 45, 90, 135].map((a) => (
        <Ellipse
          key={`e${a}`}
          cx={cx}
          cy={cy}
          rx={3.1}
          ry={9.2}
          transform={`rotate(${a} ${cx} ${cy})`}
          fill="none"
          stroke={ROSETTE_STROKE}
          strokeWidth={0.5}
        />
      ))}
      {petals.map((a) => {
        const r = (a * Math.PI) / 180
        return (
          <Circle
            key={`c${a}`}
            cx={cx + 6.1 * Math.sin(r)}
            cy={cy - 6.1 * Math.cos(r)}
            r={2.9}
            fill="none"
            stroke={ROSETTE_STROKE}
            strokeWidth={0.5}
          />
        )
      })}
      <Circle cx={cx} cy={cy} r={2.4} fill="none" stroke={ROSETTE_STROKE} strokeWidth={0.5} />
      <Circle cx={cx} cy={cy} r={6.1} fill="none" stroke={ROSETTE_STROKE} strokeWidth={0.4} />
    </G>
  )
}

function RosetteBorder() {
  const cols = 26
  const rows = 37
  const stepX = (W - 2 * BAND) / (cols - 1)
  const stepY = (H - 2 * BAND) / (rows - 1)
  const items: { x: number; y: number }[] = []
  for (let i = 0; i < cols; i++) {
    items.push({ x: BAND + i * stepX, y: BAND })
    items.push({ x: BAND + i * stepX, y: H - BAND })
  }
  for (let j = 1; j < rows - 1; j++) {
    items.push({ x: BAND, y: BAND + j * stepY })
    items.push({ x: W - BAND, y: BAND + j * stepY })
  }
  return (
    <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", top: 0, left: 0 }}>
      {items.map((p, i) => (
        <Rosette key={i} cx={p.x} cy={p.y} />
      ))}
      {/* Outer frame (grey, white inside) and inner hairline frame */}
      <Rect x={22.9} y={22.76} width={549.7} height={796.73} fill="#ffffff" stroke="#6f6f6f" strokeWidth={0.75} />
      <Rect x={28.5} y={28.5} width={538.5} height={785.25} fill="none" stroke="#bdbdbd" strokeWidth={0.6} />
      {/* Double box around the company name */}
      <Rect x={73.12} y={209.62} width={449.26} height={88.5} fill="none" stroke={INK} strokeWidth={0.75} />
      <Rect x={76.88} y={213.38} width={441.74} height={81} fill="none" stroke={INK} strokeWidth={0.75} />
    </Svg>
  )
}

/* ─── Certification badges (vector) ─────────────────────────────────────── */

type BadgeSpec = { cx: number; color: string; top: string; main: string; sub: string }
const BADGE_CY = 565.5
const BADGES: BadgeSpec[] = [
  { cx: 121.5, color: "#0B5CAD", top: "CERTIFIED", main: "ISO", sub: "9001:2015" },
  { cx: 238.9, color: "#1E8E3E", top: "CERTIFIED", main: "ISO", sub: "14001:2015" },
  { cx: 356.25, color: "#1F3C88", top: "CERTIFIED", main: "ISO", sub: "45001:2018" },
  { cx: 473.6, color: "#0E8A8A", top: "GLOBAL RECYCLED", main: "GRS", sub: "STANDARD" },
]

function Badge({ cx, color, top, main, sub }: BadgeSpec) {
  const R = 21.5
  const dots = Array.from({ length: 28 }, (_, i) => (i * 2 * Math.PI) / 28)
  return (
    <>
      <Svg
        width={2 * R + 2}
        height={2 * R + 2}
        viewBox={`0 0 ${2 * R + 2} ${2 * R + 2}`}
        style={{ position: "absolute", left: cx - R - 1, top: BADGE_CY - R - 1 }}
      >
        <Circle cx={R + 1} cy={R + 1} r={R} fill={color} />
        <Circle cx={R + 1} cy={R + 1} r={R - 2.2} fill="none" stroke="#ffffff" strokeWidth={0.6} />
        {dots.map((a, i) => (
          <Circle key={i} cx={R + 1 + (R - 4) * Math.cos(a)} cy={R + 1 + (R - 4) * Math.sin(a)} r={0.4} fill="#ffffff" />
        ))}
        <Rect x={R + 1 - 7.5} y={R + 1 + 2.2} width={15} height={0.4} fill="#ffffff" />
      </Svg>
      <Centered text={top} fam="L" weight={700} size={top.length > 10 ? 2.0 : 2.6} color="#ffffff" cx={cx} baseline={BADGE_CY - 7.6} width={36} ls={0.3} />
      <Centered text={main} fam="L" weight={700} size={10.5} color="#ffffff" cx={cx} baseline={BADGE_CY + 1.5} width={30} />
      <Centered text={sub} fam="L" weight={700} size={sub.length > 9 ? 3.6 : 3.9} color="#ffffff" cx={cx} baseline={BADGE_CY + 7.9} width={26} ls={0.1} />
    </>
  )
}

/* ─── Variable fields ───────────────────────────────────────────────────── */

export interface ServiceCertificateData {
  certificateNumber: string
  companyName: string
  location: string
  fiscalYear: string
  totalWasteKg: number
  cigaretteButts: number
  microplasticUpcycledKg: number
  recycledPercent: number
  issuedBy: string
  /** e.g. "28 Sep 2026" */
  issueDate: string
  /** e.g. "28 Sep 2027" */
  validTill: string
  customerId: string
  logoUrl?: string | null
  verifyUrl: string
  /** PNG data URL of the static QR code that encodes `verifyUrl`. */
  qrDataUrl: string
  phone?: string
}

const fmtKg = (n: number) =>
  `${(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KG`
const fmtInt = (n: number) => Math.max(0, Math.round(Number(n) || 0)).toLocaleString("en-IN")

/** One line in the box, shrinking from 27pt; wraps to two lines only for very long names. */
function CompanyName({ name }: { name: string }) {
  const MAX_W = 420
  const natural = measure(CRIMSON_BOLD, name, 27)
  if (natural <= MAX_W) {
    return <Centered text={name} fam="C" weight={700} size={27} color={INK} cx={CX} baseline={246.75} width={MAX_W + 8} />
  }
  const size = Math.max(14, (27 * MAX_W) / natural)
  if (measure(CRIMSON_BOLD, name, size) <= MAX_W) {
    // keep the visual centre of the line where the 27pt line sits
    return <Centered text={name} fam="C" weight={700} size={size} color={INK} cx={CX} baseline={246.75 - (27 - size) * 0.33} width={MAX_W + 8} />
  }
  return (
    <Centered text={name} fam="C" weight={700} size={15} color={INK} cx={CX} baseline={236.2} width={MAX_W + 8} lineHeight={1.12} />
  )
}

function Location({ text }: { text: string }) {
  const value = text.toUpperCase()
  const MAX_W = 420
  let size = 14.25
  let ls = 2.57
  const w = measure(CRIMSON_SEMI, value, size, ls)
  if (w > MAX_W) {
    const k = Math.max(0.5, MAX_W / w)
    size *= k
    ls *= k
  }
  return (
    <Centered text={value} fam="C" weight={600} size={size} color="#333333" cx={CX} baseline={279.75 - (14.25 - size) * 0.33} width={MAX_W + 20} ls={ls} />
  )
}

function Metric({ value, cx, baseline }: { value: string; cx: number; baseline: number }) {
  const MAX_W = 220
  let size = 18.75
  const w = measure(LIBRE_BOLD, value, size)
  if (w > MAX_W) size = (size * MAX_W) / w
  return (
    <Centered text={value} fam="L" weight={700} size={size} color={BLACK} cx={cx} baseline={baseline - (18.75 - size) * 0.35} width={MAX_W + 10} />
  )
}

export function CertificateOfServicesPdf({ data }: { data: ServiceCertificateData }) {
  registerFonts()
  const company = (data.companyName || "Partner Organization").trim()
  const recycled = Number.isFinite(Number(data.recycledPercent)) ? Number(data.recycledPercent) : 80
  const LEFT = 180.4
  const RIGHT = 415.2

  return (
    <Document
      title={`Clean Environmental Partnership Certificate — ${company}`}
      author="Buffindia Receptacles Pvt. Ltd."
      subject={`Certificate No. ${data.certificateNumber}`}
      creator="Buffindia Impact Portal"
      producer="Buffindia Impact Portal"
    >
      <Page size={[W, H]} style={{ padding: 0, backgroundColor: "#ffffff" }}>
        <View style={{ width: W, height: H, position: "relative" }}>
          <RosetteBorder />
          {RULES.map(([x0, y0, x1, y1, c], i) => (
            <View key={i} style={{ position: "absolute", left: x0, top: y0, width: x1 - x0, height: y1 - y0, backgroundColor: c }} />
          ))}

          <Image src={asset("buffindia-logo.png")} style={{ position: "absolute", left: 252, top: 43.5, width: 91.5, height: 39 }} />
          <Image src={asset("signature.png")} style={{ position: "absolute", left: 355.5, top: 724.5, width: 166.5, height: 39 }} />

          {STATIC_TEXT.map(([t, fam, weight, size, color, x, y, ls], i) => (
            <At key={i} text={t} fam={fam} weight={weight} size={size} color={color} x={x} baseline={y} ls={ls} />
          ))}

          {BADGES.map((b) => (
            <Badge key={b.sub} {...b} />
          ))}

          <CompanyName name={company} />
          <Location text={data.location || "India"} />

          <Metric value={fmtKg(data.totalWasteKg)} cx={LEFT} baseline={438.75} />
          <Metric value={fmtInt(data.cigaretteButts)} cx={RIGHT} baseline={438.75} />
          <Metric value={fmtKg(data.microplasticUpcycledKg)} cx={LEFT} baseline={487.5} />
          <Metric value={`${recycled}%`} cx={RIGHT} baseline={487.5} />

          {/* Static QR → direct verification URL (also clickable in PDF viewers). */}
          <Link src={data.verifyUrl} style={{ position: "absolute", top: 632, left: 273.5, width: 48.5, height: 48.5 }}>
            <Image src={data.qrDataUrl} style={{ width: 48.5, height: 48.5 }} />
          </Link>

          <View
            style={{
              position: "absolute",
              top: 711.75 - ASC.L * 8.625,
              left: 40,
              width: W - 80,
              flexDirection: "row",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontFamily: FAMILY.L, fontSize: 8.625, color: GREY }}>Certificate No.: </Text>
            <Text style={{ fontFamily: FAMILY.L, fontWeight: 700, fontSize: 8.625, color: BLACK }}>{data.certificateNumber}</Text>
            <Text style={{ fontFamily: FAMILY.L, fontSize: 8.625, color: "#9a9a9a", marginHorizontal: 9 }}>|</Text>
            <Text style={{ fontFamily: FAMILY.L, fontSize: 8.625, color: GREY }}>Customer ID: </Text>
            <Text style={{ fontFamily: FAMILY.L, fontWeight: 700, fontSize: 8.625, color: BLACK }}>{data.customerId}</Text>
          </View>

          <Centered text={data.issueDate} fam="L" weight={700} size={9.75} color={INK} cx={156.75} baseline={758.25} width={180} />
          <Centered text={`Valid until ${data.validTill}`} fam="L" weight={400} size={7.5} color={GREY} cx={156.75} baseline={795.0} width={180} />
        </View>
      </Page>
    </Document>
  )
}
