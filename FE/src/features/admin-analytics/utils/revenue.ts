/** One settled case from billing's GET /admin/billing/stats/revenue */
export interface RevenueRow {
  /** The settlement; with settledAt it is the next page's cursor */
  id: string
  reviewCaseId: string
  settledAt: string
  /** What the client paid = userRefund + expertPayout + platformFee */
  paid: number
  userRefund: number
  expertPayout: number
  /** The platform's revenue; the other parts are passed through */
  platformFee: number
  /** null for a case settled before the service was recorded */
  serviceCode: string | null
  /** The rule behind the split, COMPLETED for a normal completion; null when unknown */
  outcome: string | null
}

export interface RevenuePage {
  items: RevenueRow[]
  /** Cursor of the next page; null on the last one */
  nextAt: string | null
  nextId: string | null
}

/** Cases and money of one source; key null when unknown */
export interface RevenueGroup {
  key: string | null
  cases: number
  userRefund: number
  expertPayout: number
  platformFee: number
}

/** GET /admin/billing/stats/revenue/summary, counted in the database */
export interface RevenueSummary {
  cases: number
  paid: number
  userRefund: number
  expertPayout: number
  platformFee: number
  /** Cases whose split may still change (under review or settled less than 7 days ago) */
  byService: RevenueGroup[]
  byOutcome: RevenueGroup[]
}

/** yyyy-MM-dd of a local date */
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const parse = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** The range of the same length right before [from, to], to compare with */
export function rangeBefore(from: string, to: string) {
  const start = parse(from)
  const days =
    Math.round((parse(to).getTime() - start.getTime()) / 86_400_000) + 1
  const end = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() - 1
  )
  const begin = new Date(
    end.getFullYear(),
    end.getMonth(),
    end.getDate() - days + 1
  )
  return { from: isoDay(begin), to: isoDay(end) }
}

/** This month, quarter or year up to today */
export function presetRange(preset: 'month' | 'quarter' | 'year', today: Date) {
  const y = today.getFullYear()
  const m =
    preset === 'month'
      ? today.getMonth()
      : preset === 'quarter'
        ? today.getMonth() - (today.getMonth() % 3)
        : 0
  return { from: isoDay(new Date(y, m, 1)), to: isoDay(today) }
}
