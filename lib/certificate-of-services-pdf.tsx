import React from "react"
import path from "path"
import { Document, Font, Image, Link, Page, Text, View } from "@react-pdf/renderer"

/**
 * Certificate of Clean Environmental Partnership (portrait A4).
 *
 * The background is the approved design (Certificate_B_Clean_Environmental_Partnership.pdf)
 * rendered at 4K (~460 dpi, lossless PNG) with every variable field blanked out. Only the variable fields are
 * drawn here, at the exact positions/fonts of the original design.
 */

const font = (f: string) => path.join(process.cwd(), "public", "fonts", f)
const TEMPLATE = path.join(process.cwd(), "public", "report-assets", "certificate", "cep-template.png")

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

const W = 595.28
const H = 841.89
const CX = 297.64 // horizontal centre of the page
const INK = "#111111"
const BLACK = "#000000"
const GREY = "#444444"
const LOC = "#333333"

// Advance widths (per 1000 em) for ASCII 32..126 — used to auto-fit long names.
const CRIMSON_BOLD = [204,188,315,462,453,645,685,195,302,302,406,520,214,317,199,415,503,374,464,445,480,438,449,459,453,442,197,210,453,518,456,342,763,703,591,623,707,584,540,688,710,338,361,703,584,886,759,687,559,713,666,472,649,716,712,1068,750,653,620,303,403,303,379,517,241,475,551,441,541,450,371,474,577,319,298,605,326,867,591,511,554,504,454,383,356,585,583,859,591,531,420,320,152,320,557]
const CRIMSON_SEMI = [204,174,313,461,446,630,665,196,274,275,405,519,208,316,187,406,493,371,493,493,493,493,493,493,493,493,186,210,453,516,455,318,763,719,572,624,691,570,525,686,691,315,354,689,570,892,735,677,533,727,669,480,648,716,698,1053,734,642,607,269,399,270,379,571,241,441,513,425,508,426,341,466,564,276,268,582,288,824,570,495,527,505,420,369,342,542,547,796,553,500,421,283,142,282,508]
const LIBRE_BOLD = [266,311,392,702,644,712,891,213,343,343,492,560,262,457,260,477,755,436,651,637,664,595,674,516,635,674,284,295,593,618,593,403,1061,809,797,823,919,764,689,876,945,429,407,822,755,1145,940,943,717,949,815,663,827,880,805,1227,848,760,797,392,477,392,492,730,299,574,674,564,694,585,443,610,714,361,331,664,355,1106,727,660,697,674,498,466,382,709,624,891,648,646,568,354,295,354,562]
// Crimson Text uses 1024 units/em; the tables above are already scaled to 1000.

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

/** Crimson Text / Libre Baskerville line box (ascent − descent) in em — matches the design's text boxes. */
const CRIMSON_LH = 1331 / 1024
const LIBRE_LH = 1.24

type Abs = {
  children: React.ReactNode
  top: number
  /** centre x */
  cx: number
  width: number
  size: number
  family: "Crimson Text" | "Libre Baskerville"
  weight: 400 | 600 | 700
  color: string
  letterSpacing?: number
  lineHeight?: number
}

function Centered({ children, top, cx, width, size, family, weight, color, letterSpacing, lineHeight }: Abs) {
  return (
    <Text
      style={{
        position: "absolute",
        top,
        left: cx - width / 2 + (letterSpacing ? letterSpacing / 2 : 0),
        width,
        textAlign: "center",
        fontFamily: family,
        fontWeight: weight,
        fontSize: size,
        color,
        letterSpacing,
        lineHeight,
      }}
    >
      {children}
    </Text>
  )
}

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

/** Company name: one line in the box, shrinking from 27pt; wraps to two lines only for very long names. */
function CompanyName({ name }: { name: string }) {
  const MAX_W = 420
  const CENTRE_Y = 239.4 // vertical centre of the name line in the design
  const natural = measure(CRIMSON_BOLD, name, 27)
  let size = natural > MAX_W ? Math.max(14, (27 * MAX_W) / natural) : 27
  let lines = 1
  if (measure(CRIMSON_BOLD, name, size) > MAX_W) {
    size = 15
    lines = 2
  }
  const lineHeight = lines === 2 ? 1.12 : CRIMSON_LH
  const blockH = size * lineHeight * lines
  return (
    <Centered
      top={CENTRE_Y - blockH / 2}
      cx={CX}
      width={MAX_W + 8}
      size={size}
      family="Crimson Text"
      weight={700}
      color={INK}
      lineHeight={lineHeight}
    >
      {name}
    </Centered>
  )
}

function Location({ text }: { text: string }) {
  const value = text.toUpperCase()
  const MAX_W = 420
  const CENTRE_Y = 276.6
  let size = 14.25
  let ls = 2.57
  const w = measure(CRIMSON_SEMI, value, size, ls)
  if (w > MAX_W) {
    const k = Math.max(0.5, MAX_W / w)
    size *= k
    ls *= k
  }
  return (
    <Centered
      top={CENTRE_Y - (size * CRIMSON_LH) / 2}
      cx={CX}
      width={MAX_W + 20}
      size={size}
      family="Crimson Text"
      weight={600}
      color={LOC}
      letterSpacing={ls}
    >
      {value}
    </Centered>
  )
}

function Metric({ value, cx, top }: { value: string; cx: number; top: number }) {
  const MAX_W = 220
  let size = 18.75
  const w = measure(LIBRE_BOLD, value, size)
  if (w > MAX_W) size = (size * MAX_W) / w
  const centreY = top + (18.75 * LIBRE_LH) / 2
  return (
    <Centered
      top={centreY - (size * LIBRE_LH) / 2}
      cx={cx}
      width={MAX_W + 10}
      size={size}
      family="Libre Baskerville"
      weight={700}
      color={BLACK}
    >
      {value}
    </Centered>
  )
}

export function CertificateOfServicesPdf({ data }: { data: ServiceCertificateData }) {
  registerFonts()
  const company = (data.companyName || "Partner Organization").trim()
  const recycled = Number.isFinite(Number(data.recycledPercent)) ? Number(data.recycledPercent) : 80

  // Metric grid: columns split at x = 297.8 between x = 63 and 532.5.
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
      <Page size={[W, H]} style={{ padding: 0 }}>
        <View style={{ width: W, height: H, position: "relative" }}>
        <Image src={TEMPLATE} style={{ position: "absolute", top: 0, left: 0, width: W, height: H }} />

        <CompanyName name={company} />
        <Location text={data.location || "India"} />

        <Metric value={fmtKg(data.totalWasteKg)} cx={LEFT} top={421.0} />
        <Metric value={fmtInt(data.cigaretteButts)} cx={RIGHT} top={421.0} />
        <Metric value={fmtKg(data.microplasticUpcycledKg)} cx={LEFT} top={469.8} />
        <Metric value={`${recycled}%`} cx={RIGHT} top={469.8} />

        {/* Static QR → direct verification URL (clickable in PDF viewers too). */}
        <Link
          src={data.verifyUrl}
          style={{ position: "absolute", top: 632, left: 273.5, width: 48.5, height: 48.5 }}
        >
          <Image src={data.qrDataUrl} style={{ width: 48.5, height: 48.5 }} />
        </Link>

        <View
          style={{
            position: "absolute",
            top: 703.4,
            left: 40,
            width: W - 80,
            flexDirection: "row",
            justifyContent: "center",
            alignItems: "flex-end",
          }}
        >
          <Text style={{ fontFamily: "Libre Baskerville", fontSize: 8.625, color: GREY }}>Certificate No.: </Text>
          <Text style={{ fontFamily: "Libre Baskerville", fontWeight: 700, fontSize: 8.625, color: BLACK }}>
            {data.certificateNumber}
          </Text>
          <Text style={{ fontFamily: "Libre Baskerville", fontSize: 8.625, color: "#9a9a9a", marginHorizontal: 9 }}>
            |
          </Text>
          <Text style={{ fontFamily: "Libre Baskerville", fontSize: 8.625, color: GREY }}>Customer ID: </Text>
          <Text style={{ fontFamily: "Libre Baskerville", fontWeight: 700, fontSize: 8.625, color: BLACK }}>
            {data.customerId}
          </Text>
        </View>

        <Centered top={749.3} cx={156.75} width={180} size={9.75} family="Libre Baskerville" weight={700} color={INK}>
          {data.issueDate}
        </Centered>
        <Centered top={787.7} cx={156.75} width={180} size={7.5} family="Libre Baskerville" weight={400} color={GREY}>
          {`Valid until ${data.validTill}`}
        </Centered>
        </View>
      </Page>
    </Document>
  )
}
