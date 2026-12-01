import type { Metadata } from "next"
import { getCertificateVerification, normalizeCertificateNumber } from "@/lib/certificate-verify"
import { CertificateVerifyView } from "@/components/certificate/verify-view"

export const dynamic = "force-dynamic"
export const revalidate = 0

type Props = { params: Promise<{ certificateNumber: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { certificateNumber } = await params
  const number = normalizeCertificateNumber(certificateNumber) || "Certificate"
  return {
    title: `Verify ${number}`,
    description: "Verify a Buffindia Clean Environmental Partnership Certificate.",
    // Client data — keep verification pages out of search engines.
    robots: { index: false, follow: false, nocache: true },
  }
}

export default async function CertificateVerifyPage({ params }: Props) {
  const { certificateNumber } = await params
  const requested = normalizeCertificateNumber(certificateNumber) || String(certificateNumber || "").slice(0, 80)

  let result: Awaited<ReturnType<typeof getCertificateVerification>> = null
  let failed = false
  try {
    result = await getCertificateVerification(certificateNumber)
  } catch (e) {
    console.error("Certificate verify error:", e)
    failed = true
  }

  return <CertificateVerifyView requested={requested} data={result} failed={failed} />
}
