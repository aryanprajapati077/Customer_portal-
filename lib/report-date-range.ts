/** Resolve report date windows for ESG downloads / filters */

export type ReportRangeKey =
  | "this-year"
  | "quarterly"
  | "installation"
  | "month"
  | "custom"

export interface ReportDateWindow {
  startDate?: Date
  endDate?: Date
  /** YYYY-MM used by legacy period-as-of filtering when only end bound matters */
  period?: string
  /** Short title shown as the main reporting-period heading */
  label: string
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0)
}

function endOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999)
}

function endOfMonth(year: number, monthIndex: number) {
  return new Date(year, monthIndex + 1, 0, 23, 59, 59, 999)
}

export function formatWindowDay(d: Date): string {
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
}

/** Calendar line under the reporting-period title, e.g. "01 Oct 2026 to 05 Oct 2026". */
export function formatWindowRangeText(start?: Date | null, end?: Date | null): string {
  if (start && end && !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
    return `${formatWindowDay(start)} to ${formatWindowDay(end)}`
  }
  if (end && !Number.isNaN(end.getTime())) {
    return `Till ${formatWindowDay(end)}`
  }
  if (start && !Number.isNaN(start.getTime())) {
    return `From ${formatWindowDay(start)}`
  }
  return ""
}

export function resolveReportDateWindow(options: {
  range?: string | null
  period?: string | null
  startDate?: string | null
  endDate?: string | null
}): ReportDateWindow {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  const range = (options.range || "installation") as ReportRangeKey

  if (range === "custom") {
    const start = options.startDate ? startOfDay(new Date(options.startDate)) : undefined
    const end = options.endDate ? endOfDay(new Date(options.endDate)) : endOfDay(now)
    if (start && Number.isNaN(start.getTime())) {
      return { label: "Custom range", endDate: end }
    }
    if (end && Number.isNaN(end.getTime())) {
      return { startDate: start, label: "Custom range" }
    }
    const label =
      start && end
        ? `${formatWindowDay(start)} – ${formatWindowDay(end)}`
        : "Custom range"
    return { startDate: start, endDate: end, label }
  }

  if (range === "this-year") {
    return {
      startDate: new Date(y, 0, 1, 0, 0, 0, 0),
      endDate: endOfDay(now),
      period: `${y}-12`,
      label: `Current Year ${y}`,
    }
  }

  if (range === "quarterly") {
    const qStartMonth = Math.floor(m / 3) * 3
    const qEndMonth = qStartMonth + 2
    const q = Math.floor(m / 3) + 1
    return {
      startDate: new Date(y, qStartMonth, 1, 0, 0, 0, 0),
      endDate: endOfDay(now),
      period: `${y}-${String(qEndMonth + 1).padStart(2, "0")}`,
      label: `Q${q} ${y} to date`,
    }
  }

  if (range === "month") {
    const period =
      options.period && /^\d{4}-\d{2}$/.test(options.period)
        ? options.period
        : `${y}-${String(m + 1).padStart(2, "0")}`
    const [py, pm] = period.split("-").map(Number)
    return {
      startDate: new Date(py, pm - 1, 1, 0, 0, 0, 0),
      endDate: endOfMonth(py, pm - 1),
      period,
      label: new Date(py, pm - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
    }
  }

  // Monthly email / admin Quick Report: period only (no portal range).
  // Cover shows the calendar month; generators treat this as cumulative from installation → month end.
  if (options.period && /^\d{4}-\d{2}$/.test(options.period) && !options.range) {
    const [py, pm] = options.period.split("-").map(Number)
    return {
      // No startDate → collections stay cumulative from installation; endDate caps at month end.
      endDate: endOfMonth(py, pm - 1),
      period: options.period,
      label: new Date(py, pm - 1, 1).toLocaleDateString("en-GB", {
        month: "long",
        year: "numeric",
      }),
    }
  }

  // Portal row download: installation → end of the chosen month.
  if (range === "installation" && options.period && /^\d{4}-\d{2}$/.test(options.period)) {
    const [py, pm] = options.period.split("-").map(Number)
    // Short month: the PDF's narrow period card hyphenates longer names.
    const month = new Date(py, pm - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" })
    return {
      endDate: endOfMonth(py, pm - 1),
      period: options.period,
      label: `Installation to ${month}`,
    }
  }

  return {
    endDate: endOfDay(now),
    label: "Installation till date",
  }
}
