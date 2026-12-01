import type { Metadata } from "next"
import { ShieldCheck } from "lucide-react"
import { CertificateLookup, CertificateVerifyShell } from "@/components/certificate/verify-view"

export const metadata: Metadata = {
  title: "Verify a certificate",
  description: "Verify a Buffindia Clean Environmental Partnership Certificate by its certificate number.",
}

export default function CertificateVerifyIndexPage() {
  return (
    <CertificateVerifyShell>
      <div className="mx-auto max-w-xl py-10 text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#1B7339] text-white">
          <ShieldCheck className="h-8 w-8" />
        </span>
        <h1 className="mt-6 font-serif text-3xl font-bold text-[#14231A] sm:text-4xl">Verify a certificate</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#5F6B65]">
          Scan the QR code on a Buffindia Clean Environmental Partnership Certificate, or enter the certificate number
          printed below the QR code.
        </p>
        <div className="mt-8">
          <CertificateLookup />
        </div>
      </div>
    </CertificateVerifyShell>
  )
}
