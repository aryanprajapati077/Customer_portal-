/**
 * Editable wording of the quotation PDF (client + server safe).
 *
 * Numbers, client details and the proforma table always come from the quotation form;
 * everything that is "words" lives here, so it can be edited like a Word document and
 * saved as a reusable template. `null` content on a quotation = the standard wording.
 *
 * Text supports **bold** and these placeholders, filled in from the form:
 *   {client} {brand} {trade} {city} {date} {piNo} {duration}
 */

export type ListItem = { text: string; sub: string[] }
export type Step = { title: string; text: string }

export type Block =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: ListItem[] }
  | { kind: "highlights"; items: string[] }
  | { kind: "steps"; items: Step[] }

export type BlockKind = Block["kind"]

export type TextPage = { title: string; subtitle: string; blocks: Block[] }

export type QuotationContent = {
  /** Pages left out of the PDF */
  hidden: { scope: boolean; client: boolean; complimentary: boolean }
  cover: {
    subject: string
    blocks: Block[]
    signoff: string
    showSignature: boolean
    signerName: string
    /** One line per line break */
    signerLines: string
  }
  commercials: {
    title: string
    /** Empty = automatic ("Annual AMC with Disposal Units on Rent (For Basic Kiosk)") */
    subtitle: string
    specialLabel: string
  }
  invoice: {
    title: string
    seller: string
    sellerLines: string
    bankName: string
    bankBranch: string
    bankAccount: string
    bankIfsc: string
    specialLabel: string
    termsTitle: string
    terms: string[]
    termsNote: string
    signFor: string
    signatory: string
  }
  scope: TextPage
  client: TextPage & {
    showSignatures: boolean
    providerFor: string
    providerName: string
    providerTitle: string
    clientFor: string
  }
  /** Extra pages added by the user, printed after the client page */
  extraPages: TextPage[]
}

const p = (text: string): Block => ({ kind: "paragraph", text })
const h = (text: string): Block => ({ kind: "heading", text })
const list = (items: (string | ListItem)[]): Block => ({
  kind: "list",
  items: items.map((x) => (typeof x === "string" ? { text: x, sub: [] } : x)),
})

export function defaultContent(): QuotationContent {
  return {
    hidden: { scope: false, client: false, complimentary: false },
    cover: {
      subject: "Subject: Proforma for Cigarette Waste Management Solution",
      blocks: [
        p("Dear Sustainability Partner,"),
        p(
          "Thank you for your interest in Buffindia’s Cigarette Waste Management Solution — an initiative focused on making urban spaces cleaner and healthier.",
        ),
        p("We are pleased to share our customized proposal for the installation and servicing of our educative cigarette disposal kiosk."),
        h("KEY SOLUTION HIGHLIGHTS"),
        {
          kind: "highlights",
          items: [
            "Educative Disposal Units to encourage responsible disposal",
            "On-site Engagement to drive behavioural change",
            "Door-to-Door Collection for hassle-free maintenance",
            "Monthly Environmental Impact Reporting",
            "Certification as a “Cigarette Waste-Free Premises”",
            "Cost-effective and value-driven sustainability model",
          ],
        },
        p("This proposal has been tailored to your site’s requirements. We would be happy to connect and take this forward."),
        p("We look forward to building a long-term sustainable partnership."),
      ],
      signoff: "Warm regards,",
      showSignature: true,
      signerName: "Ketan Prajapati",
      signerLines: "Founding Director\nBuffindia Receptacles Pvt Ltd\nwww.buffindia.com\nketan@buffindia.com",
    },
    commercials: { title: "Proposed Commercials", subtitle: "", specialLabel: "SPECIAL CONDITIONS" },
    invoice: {
      title: "PROFORMA INVOICE",
      seller: "Buffindia Receptacles Private Limited",
      sellerLines: "GSTIN : 24AAICB0616J1ZY\nCIN : U36999GJ2018PTC104688\naccounts@buffindia.com  ·  9512120366",
      bankName: "HDFC Bank Ltd",
      bankBranch: "Odhav Kathwada Branch",
      bankAccount: "50200035165761",
      bankIfsc: "HDFC0004289",
      specialLabel: "Special Conditions (if applicable)",
      termsTitle: "Terms & Conditions :",
      terms: [
        "Proforma is valid for 15 days",
        "Payment: 100% Advance",
        "Confidentiality: Client info is secure, disclosed only by law.",
        "Liability: Limited to fees paid; no indirect damages.",
        "Non-Payment: May lead to service suspension and record hold.",
        "Disputes: Raise within 15 Days subject to Ahmedabad jurisdiction.",
        "We are an MSME registered company. Payments are due within 45 days from the invoice date.",
      ],
      termsNote: "This is a computer-generated proforma invoice. E. & O. E.",
      signFor: "For, Buffindia Receptacles Private Limited",
      signatory: "Authorised Signatory",
    },
    scope: {
      title: "Scope & Responsibilities",
      subtitle: "Scope of services and Service Provider responsibilities",
      blocks: [
        h("SCOPE OF SERVICES"),
        list([
          "Installation of cigarette waste disposal units on rental basis for the period of {duration}, effective from the date of installation.",
          "Maintenance of cigarette waste disposal units shall be carried out as and when required by the Service Provider, and the Client may also request maintenance whenever required.",
          "Door collection of cigarette waste will happen on a monthly basis.",
          "Service impact reporting will be provided every month.",
          "Cigarette waste management certification.",
          "Providing recycled products equivalent to the commercial value (taxable amount) as per mutual agreement within 30 days after receiving payment & product confirmation.",
        ]),
        h("SERVICE PROVIDER RESPONSIBILITIES"),
        list([
          "The Service Provider shall provide cigarette waste management services as part of the agreed service plan.",
          "The Service Provider shall collect cigarette waste as per the agreed service schedule.",
          "The Service Provider shall provide periodic service impact reports covering collection, processing, recycling, and environmental impact once a month, and the Client can check them at any time on the portal.",
          "The Service Provider shall provide certification for maintaining a cigarette waste-free premise.",
          "The Service Provider shall provide recycled products equivalent to the taxable commercial value, based on mutual agreement with the Client.",
          "In case any kiosk or disposal unit is found missing from the Client’s premises, a charge of ₹10,000 for Advance Kiosk and ₹5,000 for Basic Kiosk will be applicable.",
        ]),
        h("HOW IT WORKS"),
        {
          kind: "steps",
          items: [
            { title: "Install", text: "Disposal units installed at your premises on a rental basis" },
            { title: "Collect", text: "Cigarette waste collected from your door as per the agreed schedule" },
            { title: "Recycle", text: "Waste processed and recycled into eco-friendly products" },
            { title: "Report", text: "Service impact reports and cigarette waste management certification" },
          ],
        },
      ],
    },
    client: {
      title: "Client Responsibilities & Acknowledgement",
      subtitle: "Client obligations, liability, ownership and authorised signatures",
      blocks: [
        h("CLIENT RESPONSIBILITIES"),
        list([
          "The Client’s housekeeping team shall collect and store cigarette waste from disposal units into the provided storage container on a daily basis.",
          "The Client shall allocate designated smoking areas within the premises for certification purposes.",
          {
            text: "The Client shall provide necessary approvals for:",
            sub: [
              "Entry and exit of the Service Provider",
              "Interaction with employees, facility management teams, and visitors for awareness activities",
              "Space for conducting awareness and engagement activities",
              "Display and broadcasting of awareness-related materials",
            ],
          },
          "The Client shall make 100% payment within the agreed timeline from the date of installation of services.",
        ]),
        h("RESPONSIBILITY"),
        p("The Client shall be responsible for any fire-related hazards arising from improper use of the disposal units."),
        h("OWNERSHIP"),
        p("This is a rental-based service, and all installed units and related infrastructure shall remain the property of the Service Provider."),
        h("TERMINATION"),
        p("The Client can terminate this Agreement in the event of non-performance or breach of services by the Service Provider, in which case the Service Provider shall be required to refund the amount received on a pro-rata basis for the remaining service duration, and in case of termination for any other reason, the Client shall provide prior written notice as mutually agreed between both parties."),
      ],
      showSignatures: true,
      providerFor: "For Buffindia Receptacles Private Limited",
      providerName: "Ketan Prajapati",
      providerTitle: "Founding Director",
      clientFor: "For {client}",
    },
    extraPages: [],
  }
}

export function newBlock(kind: BlockKind): Block {
  switch (kind) {
    case "heading":
      return h("NEW SECTION")
    case "paragraph":
      return p("")
    case "list":
      return list([""])
    case "highlights":
      return { kind: "highlights", items: [""] }
    default:
      return { kind: "steps", items: [{ title: "Step", text: "" }] }
  }
}

export const BLOCK_LABELS: Record<BlockKind, string> = {
  heading: "Section heading",
  paragraph: "Paragraph",
  list: "Numbered list",
  highlights: "Highlight rows",
  steps: "Step cards",
}

// ── Sanitising (server side; also migrates partial / older content) ─────────

const MAX_TEXT = 3000
const str = (v: unknown, fb: string) => (typeof v === "string" ? v.slice(0, MAX_TEXT) : fb)
const bool = (v: unknown, fb: boolean) => (typeof v === "boolean" ? v : fb)
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const strArr = (v: unknown, max = 60) =>
  Array.isArray(v) ? v.slice(0, max).map((x) => (typeof x === "string" ? x.slice(0, MAX_TEXT) : "")) : null

function coerceBlocks(v: unknown, fb: Block[]): Block[] {
  if (!Array.isArray(v)) return fb
  const out: Block[] = []
  for (const raw of v.slice(0, 80)) {
    const b = obj(raw)
    switch (b.kind) {
      case "heading":
      case "paragraph":
        out.push({ kind: b.kind, text: str(b.text, "") })
        break
      case "list":
        out.push({
          kind: "list",
          items: (Array.isArray(b.items) ? b.items : []).slice(0, 60).map((x) => {
            const it = obj(x)
            return { text: str(it.text, ""), sub: strArr(it.sub, 30) ?? [] }
          }),
        })
        break
      case "highlights":
        out.push({ kind: "highlights", items: strArr(b.items, 30) ?? [] })
        break
      case "steps":
        out.push({
          kind: "steps",
          items: (Array.isArray(b.items) ? b.items : []).slice(0, 6).map((x) => {
            const it = obj(x)
            return { title: str(it.title, ""), text: str(it.text, "") }
          }),
        })
        break
    }
  }
  return out
}

function coercePage(v: unknown, fb: TextPage): TextPage {
  const o = obj(v)
  return { title: str(o.title, fb.title), subtitle: str(o.subtitle, fb.subtitle), blocks: coerceBlocks(o.blocks, fb.blocks) }
}

export function coerceContent(raw: unknown): QuotationContent | null {
  if (!raw || typeof raw !== "object") return null
  const d = defaultContent()
  const r = obj(raw)
  const hid = obj(r.hidden)
  const cv = obj(r.cover)
  const cm = obj(r.commercials)
  const inv = obj(r.invoice)
  const cl = obj(r.client)
  const s = <T extends Record<string, unknown>>(src: Record<string, unknown>, def: T, keys: (keyof T & string)[]) =>
    Object.fromEntries(keys.map((k) => [k, str(src[k], def[k] as string)])) as Partial<T>
  return {
    hidden: {
      scope: bool(hid.scope, false),
      client: bool(hid.client, false),
      complimentary: bool(hid.complimentary, false),
    },
    cover: {
      ...d.cover,
      ...s(cv, d.cover, ["subject", "signoff", "signerName", "signerLines"]),
      blocks: coerceBlocks(cv.blocks, d.cover.blocks),
      showSignature: bool(cv.showSignature, true),
    },
    commercials: { ...d.commercials, ...s(cm, d.commercials, ["title", "subtitle", "specialLabel"]) },
    invoice: {
      ...d.invoice,
      ...s(inv, d.invoice, [
        "title", "seller", "sellerLines", "bankName", "bankBranch", "bankAccount", "bankIfsc",
        "specialLabel", "termsTitle", "termsNote", "signFor", "signatory",
      ]),
      terms: strArr(inv.terms, 30) ?? d.invoice.terms,
    },
    scope: coercePage(r.scope, d.scope),
    client: {
      ...d.client,
      ...coercePage(cl, d.client),
      ...s(cl, d.client, ["providerFor", "providerName", "providerTitle", "clientFor"]),
      showSignatures: bool(cl.showSignatures, true),
    },
    extraPages: (Array.isArray(r.extraPages) ? r.extraPages : [])
      .slice(0, 10)
      .map((x) => coercePage(x, { title: "", subtitle: "", blocks: [] })),
  }
}

/** True when the content is exactly the standard wording. */
export function isDefaultContent(c: QuotationContent | null): boolean {
  return !c || JSON.stringify(c) === JSON.stringify(defaultContent())
}

// ── Placeholders and **bold** ────────────────────────────────────────────

export type Tokens = Record<"client" | "brand" | "trade" | "city" | "date" | "piNo" | "duration", string>

export const TOKEN_HELP = "{client} {brand} {trade} {city} {date} {piNo} {duration}"

export function fillTokens(text: string, t: Tokens): string {
  return text.replace(/\{(client|brand|trade|city|date|piNo|duration)\}/g, (_, k: keyof Tokens) => t[k] ?? "")
}

/** Split "a **b** c" into runs; odd runs are bold. */
export function boldRuns(text: string): { text: string; bold: boolean }[] {
  return text.split("**").map((t, i) => ({ text: t, bold: i % 2 === 1 })).filter((r) => r.text)
}
