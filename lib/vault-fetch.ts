const RETRY_DELAYS_MS = [600, 1800]
const TIMEOUT_MS = 25_000

/**
 * GET a vault endpoint, quietly retrying short-lived failures (dropped connection, server or
 * database waking up). Only for reads: repeating them is harmless.
 */
export async function getVaultJson(url: string) {
  for (let attempt = 0; ; attempt++) {
    const canRetry = attempt < RETRY_DELAYS_MS.length
    let res: Response | null = null
    try {
      res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) })
      const data = await res.json()
      if (res.ok && data?.success) return data
      if (res.status === 401) throw new VaultLoadError("Your session has expired. Please sign in again.")
      if (res.status < 500) throw new VaultLoadError(data?.error || "Could not load vault")
    } catch (e) {
      if (e instanceof VaultLoadError) throw e
      // Network failure, timeout or a non-JSON error page: retry below.
    }
    if (!canRetry) {
      throw new VaultLoadError(
        res
          ? "The server is having trouble loading the vault. Please try again in a moment."
          : "Could not reach the server. Check your internet connection and try again.",
      )
    }
    await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]))
  }
}

export class VaultLoadError extends Error {}
