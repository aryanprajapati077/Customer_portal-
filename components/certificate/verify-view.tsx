"use client"

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { animate, useReducedMotion } from "framer-motion"
import { AlertTriangle, Calendar, Cigarette, Hash, Leaf, MapPin, Recycle, Search, ShieldCheck, Trash2 } from "lucide-react"
import type { CertificateVerification } from "@/lib/certificate-verify"

const GREEN = "#1B7339"
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

const fmtKg = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtInt = (n: number) => Math.round(n).toLocaleString("en-IN")

function Header() {
  return (
    <header className="border-b border-[#E6ECE7] bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
        <Link href="/" aria-label="Buffindia home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/report-assets/buffindia-logo-brand.png" alt="Buffindia" className="h-9 w-auto sm:h-10" />
        </Link>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#D5E8DA] bg-[#F1F8F3] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#1B7339]">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Certificate verification</span>
          <span className="sm:hidden">Verification</span>
        </span>
      </div>
    </header>
  )
}

function Footer() {
  return (
    <footer className="mx-auto max-w-5xl px-4 pb-10 pt-6 text-center text-xs leading-relaxed text-[#6B7470] sm:px-6">
      Issued by <span className="font-semibold text-[#2A332E]">Buffindia Receptacles Pvt. Ltd.</span> · ISO 9001:2015 · ISO
      14001:2015 · ISO 45001:2018 · GRS ACL25050801
      <br />
      Questions about this certificate? Write to{" "}
      <a href="mailto:support@buffindia.com" className="font-medium text-[#1B7339] underline-offset-2 hover:underline">
        support@buffindia.com
      </a>
    </footer>
  )
}

/** CSS-only animations: content is fully rendered on the server and stays visible even without JavaScript. */
const ANIMATIONS = `
@keyframes cv-pop { 0% { transform: scale(0) rotate(-90deg); } 70% { transform: scale(1.08) rotate(0deg); } 100% { transform: scale(1) rotate(0deg); } }
@keyframes cv-draw { to { stroke-dashoffset: 0; } }
@keyframes cv-ripple { 0% { transform: scale(0.75); opacity: 0.5; } 100% { transform: scale(1.4); opacity: 0; } }
@keyframes cv-fade-up { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
@keyframes cv-grow { from { transform: scaleY(0); } to { transform: scaleY(1); } }
.cv-pop { animation: cv-pop 0.7s cubic-bezier(0.34, 1.56, 0.64, 1) 0.1s both; }
.cv-draw { stroke-dasharray: 60; stroke-dashoffset: 60; animation: cv-draw 0.55s ease-out both; }
.cv-ripple { animation: cv-ripple 2.4s ease-out infinite both; opacity: 0; }
.cv-fade { animation: cv-fade-up 0.55s ease-out both; }
.cv-bar { transform-origin: bottom; animation: cv-grow 0.6s ease-out both; }
@media (prefers-reduced-motion: reduce) {
  .cv-pop, .cv-fade, .cv-bar { animation: none; }
  .cv-draw { animation: none; stroke-dashoffset: 0; }
  .cv-ripple { display: none; }
}
`

/** Animated seal: the circle pops in, the tick (or cross) draws itself, rings ripple out. */
function Seal({ tone }: { tone: "valid" | "expired" | "invalid" }) {
  const color = tone === "valid" ? GREEN : tone === "expired" ? "#B7791F" : "#C53030"
  return (
    <div className="relative mx-auto flex h-36 w-36 items-center justify-center">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          aria-hidden
          className="cv-ripple absolute inset-0 rounded-full"
          style={{ border: `2px solid ${color}`, animationDelay: `${0.9 + i * 0.8}s` }}
        />
      ))}
      <div
        className="cv-pop relative flex h-28 w-28 items-center justify-center rounded-full shadow-[0_12px_40px_-12px_rgba(20,35,26,0.55)]"
        style={{ backgroundColor: color }}
      >
        <svg viewBox="0 0 52 52" className="h-16 w-16" fill="none" stroke="#fff" strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {tone === "invalid" ? (
            <>
              <path className="cv-draw" style={{ animationDelay: "0.5s" }} d="M16 16 L36 36" />
              <path className="cv-draw" style={{ animationDelay: "0.8s" }} d="M36 16 L16 36" />
            </>
          ) : (
            <path className="cv-draw" style={{ animationDelay: "0.55s" }} d="M14 27 L23 36 L39 17" />
          )}
        </svg>
      </div>
    </div>
  )
}

/** Renders the final value on the server; counts up from 0 after hydration. */
function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const reduce = useReducedMotion()
  const [shown, setShown] = useState(value)
  useEffect(() => {
    if (reduce) {
      setShown(value)
      return
    }
    setShown(0)
    const controls = animate(0, value, { duration: 1.6, delay: 0.4, ease: [0.16, 1, 0.3, 1], onUpdate: setShown })
    return () => controls.stop()
  }, [value, reduce])
  return <>{format(shown)}</>
}

function FadeIn({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <div className={`cv-fade ${className || ""}`} style={{ animationDelay: `${delay}s` }}>
      {children}
    </div>
  )
}

function Detail({ icon, label, value, mono }: { icon: ReactNode; label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-[#E6ECE7] bg-[#FAFCFA] px-4 py-3">
      <span className="mt-0.5 text-[#1B7339]">{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#7A847F]">{label}</p>
        <p className={`mt-0.5 break-words text-sm font-semibold text-[#1E2622] ${mono ? "font-mono tracking-tight" : ""}`}>{value}</p>
      </div>
    </div>
  )
}

function MetricCard({ icon, value, unit, label }: { icon: ReactNode; value: ReactNode; unit?: string; label: string }) {
  return (
    <div className="rounded-2xl border border-[#E1EBE4] bg-white p-4 text-center shadow-[0_1px_0_rgba(0,0,0,0.02)] sm:p-5">
      <span className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#EAF5EE] text-[#1B7339]">{icon}</span>
      <p className="font-serif text-2xl font-bold tabular-nums text-[#14231A] sm:text-[28px]">
        {value}
        {unit ? <span className="ml-1 text-base font-semibold text-[#4B5650]">{unit}</span> : null}
      </p>
      <p className="mt-1 text-xs text-[#66706B]">{label}</p>
    </div>
  )
}

function YearImpact({ data }: { data: CertificateVerification }) {
  const years = data.years
  const initial = years.some((y) => y.year === data.certificateYear)
    ? data.certificateYear
    : years.length
      ? years[years.length - 1].year
      : data.certificateYear
  const [year, setYear] = useState(initial)
  const current = years.find((y) => y.year === year)
  const max = useMemo(() => Math.max(0, ...(current?.months || [0])) || 1, [current])

  if (!years.length) {
    return (
      <p className="rounded-xl border border-dashed border-[#D7E2DA] px-4 py-8 text-center text-sm text-[#66706B]">
        No collections have been recorded for this partner yet.
      </p>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Year">
        {years.map((y) => (
          <button
            key={y.year}
            type="button"
            role="tab"
            aria-selected={y.year === year}
            onClick={() => setYear(y.year)}
            className={`rounded-full border px-4 py-1.5 text-sm font-semibold transition-colors ${
              y.year === year
                ? "border-[#1B7339] bg-[#1B7339] text-white"
                : "border-[#D7E2DA] bg-white text-[#2A332E] hover:border-[#1B7339] hover:text-[#1B7339]"
            }`}
          >
            {y.year}
            {y.year === data.certificateYear ? <span className="ml-1.5 text-[10px] font-medium opacity-80">· certificate year</span> : null}
          </button>
        ))}
      </div>

      {current ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-[#F1F8F3] px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5F6B65]">Waste collected in {current.year}</p>
              <p className="mt-1 font-serif text-xl font-bold tabular-nums text-[#14231A]">{fmtKg(current.wasteKg)} kg</p>
            </div>
            <div className="rounded-xl bg-[#F1F8F3] px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5F6B65]">Cigarette butts in {current.year}</p>
              <p className="mt-1 font-serif text-xl font-bold tabular-nums text-[#14231A]">{fmtInt(current.butts)}</p>
            </div>
            <div className="rounded-xl bg-[#F1F8F3] px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5F6B65]">Collections in {current.year}</p>
              <p className="mt-1 font-serif text-xl font-bold tabular-nums text-[#14231A]">{fmtInt(current.collections)}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E6ECE7] bg-white p-4 sm:p-5">
            <p className="mb-4 text-sm font-semibold text-[#2A332E]">Monthly waste collected · {current.year} (kg)</p>
            <div className="flex h-44 items-end gap-1.5 sm:gap-2.5">
              {current.months.map((kg, i) => {
                const h = kg > 0 ? Math.max(4, (kg / max) * 100) : 0
                return (
                  <div key={`${current.year}-${i}`} className="group flex h-full flex-1 flex-col items-center justify-end">
                    <span className="mb-1 text-[9px] font-medium tabular-nums text-[#4B5650] opacity-0 transition-opacity group-hover:opacity-100 sm:text-[10px]">
                      {kg > 0 ? kg.toFixed(kg >= 100 ? 0 : 1) : ""}
                    </span>
                    <div
                      className="cv-bar w-full rounded-t-md bg-[#1B7339]"
                      title={`${MONTHS[i]} ${current.year}: ${fmtKg(kg)} kg`}
                      style={{ height: Math.round((h / 100) * 136), animationDelay: `${i * 0.04}s` }}
                    />
                    <div className="h-px w-full bg-[#D7E2DA]" />
                    <span className="mt-1.5 text-[10px] text-[#7A847F] sm:text-[11px]">{MONTHS[i]}</span>
                  </div>
                )
              })}
            </div>
          </div>
        </>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-[#E6ECE7] bg-white">
        <table className="w-full min-w-[420px] text-sm">
          <thead>
            <tr className="border-b border-[#E6ECE7] bg-[#FAFCFA] text-left text-[11px] uppercase tracking-[0.1em] text-[#6B7470]">
              <th className="px-4 py-2.5 font-semibold">Year</th>
              <th className="px-4 py-2.5 text-right font-semibold">Waste (kg)</th>
              <th className="px-4 py-2.5 text-right font-semibold">Cigarette butts</th>
              <th className="px-4 py-2.5 text-right font-semibold">Collections</th>
            </tr>
          </thead>
          <tbody>
            {years.map((y) => (
              <tr
                key={y.year}
                onClick={() => setYear(y.year)}
                className={`cursor-pointer border-b border-[#EEF2EF] last:border-0 ${y.year === year ? "bg-[#F1F8F3]" : "hover:bg-[#FAFCFA]"}`}
              >
                <td className="px-4 py-2.5 font-semibold text-[#1E2622]">{y.year}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{fmtKg(y.wasteKg)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{fmtInt(y.butts)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{fmtInt(y.collections)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function CertificateLookup({ initial = "" }: { initial?: string }) {
  const router = useRouter()
  const [value, setValue] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = value.trim().toUpperCase()
    if (v) router.push(`/certificate/verify/${encodeURIComponent(v)}`)
  }
  return (
    <form onSubmit={submit} className="mx-auto flex w-full max-w-md flex-col gap-2 sm:flex-row">
      <label htmlFor="cert-no" className="sr-only">
        Certificate number
      </label>
      <input
        id="cert-no"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="e.g. BUFF-CEP-732-BI532-2026"
        autoComplete="off"
        spellCheck={false}
        className="h-11 w-full min-w-0 rounded-full border sm:flex-1 border-[#D7E2DA] bg-white px-4 font-mono text-sm uppercase tracking-tight text-[#1E2622] outline-none placeholder:normal-case placeholder:tracking-normal focus:border-[#1B7339] focus:ring-2 focus:ring-[#1B7339]/20"
      />
      <button
        type="submit"
        className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#1B7339] px-5 text-sm font-semibold text-white hover:bg-[#145a2c]"
      >
        <Search className="h-4 w-4" />
        Verify
      </button>
    </form>
  )
}

export function CertificateVerifyShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen overflow-x-hidden bg-[radial-gradient(ellipse_at_top,#EAF5EE_0%,#F7FAF8_45%,#FFFFFF_100%)] text-[#1E2622]">
      <style dangerouslySetInnerHTML={{ __html: ANIMATIONS }} />
      <Header />
      <main className="mx-auto max-w-5xl px-4 pb-6 pt-8 sm:px-6 sm:pt-12">{children}</main>
      <Footer />
    </div>
  )
}

export function CertificateVerifyView({
  requested,
  data,
  failed,
}: {
  requested: string
  data: CertificateVerification | null
  failed?: boolean
}) {
  if (!data) {
    return (
      <CertificateVerifyShell>
        <div className="mx-auto max-w-xl text-center">
          <Seal tone="invalid" />
          <FadeIn delay={0.5}>
            <h1 className="mt-6 font-serif text-3xl font-bold text-[#9B2C2C] sm:text-4xl">
              {failed ? "Verification unavailable" : "Certificate not found"}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#5F6B65]">
              {failed ? (
                "We couldn't check this certificate right now. Please try again in a few minutes."
              ) : (
                <>
                  No Buffindia certificate matches{" "}
                  <span className="break-all font-mono font-semibold text-[#1E2622]">{requested || "this number"}</span>. Check
                  the number printed on the certificate, or contact us if you believe this is a mistake.
                </>
              )}
            </p>
            <div className="mt-8">
              <CertificateLookup initial={failed ? requested : ""} />
            </div>
          </FadeIn>
        </div>
      </CertificateVerifyShell>
    )
  }

  const valid = data.status === "valid"
  return (
    <CertificateVerifyShell>
      <section className="text-center">
        <Seal tone={valid ? "valid" : "expired"} />
        <FadeIn delay={0.7}>
          <p
            className={`mt-6 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] ${
              valid ? "bg-[#E3F2E8] text-[#1B7339]" : "bg-[#FDF3E1] text-[#975A16]"
            }`}
          >
            {valid ? <ShieldCheck className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
            {valid ? "Genuine · Valid" : "Genuine · Expired"}
          </p>
          <h1 className="mt-3 font-serif text-3xl font-bold leading-tight text-[#14231A] sm:text-5xl">
            {valid ? "This certificate is verified" : "This certificate has expired"}
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-[#5F6B65] sm:text-base">
            {valid ? (
              <>
                Buffindia Receptacles Pvt. Ltd. confirms that this Clean Environmental Partnership Certificate was issued
                to <span className="font-semibold text-[#1E2622]">{data.companyName}</span> and is valid until{" "}
                <span className="font-semibold text-[#1E2622]">{data.validUntil}</span>.
              </>
            ) : (
              <>
                This certificate was genuinely issued by Buffindia Receptacles Pvt. Ltd. to{" "}
                <span className="font-semibold text-[#1E2622]">{data.companyName}</span>
                {data.validUntil ? (
                  <>
                    , but its validity ended on <span className="font-semibold text-[#1E2622]">{data.validUntil}</span>
                  </>
                ) : null}
                .
              </>
            )}
          </p>
        </FadeIn>
      </section>

      <FadeIn delay={0.9} className="mt-10">
        <div className="rounded-3xl border border-[#E1EBE4] bg-white p-5 shadow-[0_20px_60px_-30px_rgba(20,35,26,0.25)] sm:p-7">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B8954A]">
            Clean Environmental Partnership Certificate
          </p>
          <h2 className="mt-1 font-serif text-2xl font-bold text-[#14231A] sm:text-3xl">{data.companyName}</h2>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Detail icon={<Hash className="h-4 w-4" />} label="Certificate No." value={data.certificateNumber} mono />
            <Detail icon={<Hash className="h-4 w-4" />} label="Customer ID" value={data.customerId} mono />
            <Detail icon={<MapPin className="h-4 w-4" />} label="Location" value={data.location} />
            <Detail icon={<Calendar className="h-4 w-4" />} label="Date of issue" value={data.issueDate} />
            <Detail icon={<Calendar className="h-4 w-4" />} label="Valid until" value={data.validUntil || "—"} />
            <Detail
              icon={<ShieldCheck className="h-4 w-4" />}
              label="Status"
              value={<span className={valid ? "text-[#1B7339]" : "text-[#975A16]"}>{valid ? "Valid" : "Expired"}</span>}
            />
          </div>
        </div>
      </FadeIn>

      <FadeIn delay={1.05} className="mt-10">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="font-serif text-2xl font-bold text-[#14231A]">Certified impact</h3>
            <p className="text-sm text-[#66706B]">
              Figures printed on the certificate · as on {data.certifiedAsOf}
              {data.partnerSince ? ` · partner since ${data.partnerSince}` : ""}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard
            icon={<Trash2 className="h-5 w-5" />}
            value={<CountUp value={data.certified.wasteKg} format={fmtKg} />}
            unit="kg"
            label="Cigarette waste collected"
          />
          <MetricCard
            icon={<Cigarette className="h-5 w-5" />}
            value={<CountUp value={data.certified.butts} format={fmtInt} />}
            label="Cigarette butts collected"
          />
          <MetricCard
            icon={<Recycle className="h-5 w-5" />}
            value={<CountUp value={data.certified.microplasticKg} format={fmtKg} />}
            unit="kg"
            label="Microplastic recycled"
          />
          <MetricCard
            icon={<Leaf className="h-5 w-5" />}
            value={<CountUp value={data.certified.recycledPercent} format={(n) => `${Math.round(n)}%`} />}
            label="Recycled into sustainable products"
          />
        </div>
      </FadeIn>

      <FadeIn delay={1.2} className="mt-10">
        <h3 className="font-serif text-2xl font-bold text-[#14231A]">Year-wise impact</h3>
        <p className="mb-4 text-sm text-[#66706B]">
          Cigarette waste collected from {data.companyName} by Buffindia, by calendar year
          {data.totalCollections ? ` · ${fmtInt(data.totalCollections)} collections in total` : ""}.
        </p>
        <YearImpact data={data} />
      </FadeIn>

      <FadeIn delay={1.3} className="mt-12 rounded-2xl border border-[#E6ECE7] bg-white/70 p-5 text-center">
        <p className="mb-3 text-sm font-semibold text-[#2A332E]">Verify another certificate</p>
        <CertificateLookup />
      </FadeIn>
    </CertificateVerifyShell>
  )
}

