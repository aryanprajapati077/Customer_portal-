export const CUSTOMER_INDUSTRY_OPTIONS = [
  "Hotel",
  "Corporate",
  "Airport",
  "Bar & Restaurant",
  "Hotel/Corporate/Airport/Bars & Restaurant",
] as const

export function isCustomerIndustry(value: string): boolean {
  return (CUSTOMER_INDUSTRY_OPTIONS as readonly string[]).includes(value)
}

type KioskCounts = {
  noOfBasicKiosk?: number | null
  noOfAdvanceKiosk?: number | null
  noOfPanVendorKiosk?: number | null
  noOfWallMountKiosk?: number | null
}

/** Kiosk types with a count above zero in admin, e.g. "Basic Kiosk + Advance Kiosk". */
export function kioskTypeLabel(c: KioskCounts | null | undefined): string {
  const parts: string[] = []
  if (Number(c?.noOfBasicKiosk) > 0) parts.push("Basic Kiosk")
  if (Number(c?.noOfAdvanceKiosk) > 0) parts.push("Advance Kiosk")
  if (Number(c?.noOfPanVendorKiosk) > 0) parts.push("Pan Vendor Kiosk")
  if (Number(c?.noOfWallMountKiosk) > 0) parts.push("Wall Mount Kiosk")
  return parts.length ? parts.join(" + ") : "—"
}
