// The week's split into daily budgets, in % of the week (0 to 100): pure, no `claude-code`.
import type { Midnight, Week } from '../types'

export type Mode = 'classic' | 'redistribution'

// Today's budget [from, to], in % of the week, and where the bar's notches fall, in fractions of it
// (0 to 1): 1.0.1's units, so classic draws its notches to the character.
type Segment = { from: number; to: number }
type Layout = Segment & { notches: number[] }

const DAYS = 7
const DAY_MS = 86_400_000

// Days are local calendar days: the week (reset − 7 d → reset) starts and ends
// with a partial day, and the budget follows the time elapsed until midnight.
const WEEK_MS = DAYS * DAY_MS
const startOfDay = (t: number): number => new Date(t).setHours(0, 0, 0, 0)
export const endOfDay = (t: number): number => new Date(t).setHours(24, 0, 0, 0)
const weekStart = (resetsAt: string): number => Date.parse(resetsAt) - WEEK_MS

// The week as it stands at `now`: past its reset, and until Claude Code reports again, the week
// that has begun since, at 0 % used (issue #3). `resetsAt` reads as a date: `toWeek` keeps no other.
export const currentWeek = (w: Week, now: number): Week => {
  const reset = Date.parse(w.resetsAt)
  if (now < reset) return w
  const weeks = Math.floor((now - reset) / WEEK_MS) + 1
  return { percentUsed: 0, resetsAt: new Date(reset + weeks * WEEK_MS).toISOString() }
}

// Share of the week (%) elapsed at time `t`.
const weekPct = (resetsAt: string, t: number): number =>
  (Math.min(Math.max(t - weekStart(resetsAt), 0), WEEK_MS) / WEEK_MS) * 100

// Segment of the calendar day of `now`, in % of the week: [midnight, next midnight] clamped to the week.
const segmentAt = (resetsAt: string, now: number): Segment => ({
  from: weekPct(resetsAt, startOfDay(now)),
  to: weekPct(resetsAt, endOfDay(now)),
})

// The local midnights strictly after `start` and before `end`, as times.
const midnightsBetween = (start: number, end: number): number[] => {
  const out: number[] = []
  for (let t = endOfDay(start); t < end; t = endOfDay(t)) out.push(t)
  return out
}

// Positions (0 to 1) of the midnights within the week.
const midnights = (resetsAt: string): number[] => {
  const start = weekStart(resetsAt)
  return midnightsBetween(start, Date.parse(resetsAt)).map(t => (t - start) / WEEK_MS)
}

// Classic: the week split by the clock, a notch at each local midnight.
const classic = (w: Week, now: number): Layout => ({
  ...segmentAt(w.resetsAt, now),
  notches: midnights(w.resetsAt),
})

// Redistribution: what was left at midnight (`midnightPct` → 100) shared among the days left,
// from today's midnight to the reset, in proportion to their length; a notch at the reading and
// at each midnight left.
const redistribution = (w: Week, now: number, midnightPct: number): Layout => {
  const start = Math.max(startOfDay(now), weekStart(w.resetsAt))
  const end = Date.parse(w.resetsAt)
  const pct = (t: number): number => midnightPct + ((100 - midnightPct) * (t - start)) / (end - start)
  const bounds = [midnightPct, ...midnightsBetween(start, end).map(pct)]
  return {
    from: midnightPct,
    to: pct(Math.min(endOfDay(start), end)),
    notches: bounds.map(p => p / 100).filter(f => f > 0 && f < 1),
  }
}

const LAYOUTS: Record<Mode, (w: Week, now: number, midnightPct: number) => Layout> = { classic, redistribution }

// Today's budget and the notches; `midnightPct` (usage at midnight) is redistribution's. `w` is the
// week as it stands at `now` (`currentWeek`): its reset is still ahead.
export const layout = (mode: Mode, w: Week, now: number, midnightPct: number): Layout =>
  LAYOUTS[mode](w, now, midnightPct)

// Narrowest budget divided by (% of the week): a segment of no width never divides by zero.
const MIN_BUDGET = 0.1

// Where usage stands within today's budget, in % of it: 0 at its start, 100 at its end.
export const dayPct = (percentUsed: number, { from, to }: Segment): number =>
  ((percentUsed - from) / Math.max(to - from, MIN_BUDGET)) * 100

const pad = (n: number): string => String(n).padStart(2, '0')

// The local calendar date of `t`, as YYYY-MM-DD.
export const localDay = (t: number): string => {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// `v` comes from the plugin's store file: every field checked for presence and type.
const isMidnight = (v: unknown): v is Midnight => {
  const m = v as Partial<Midnight> | null
  return typeof m === 'object' && m !== null
    && typeof m.day === 'string' && typeof m.resetsAt === 'string' && Number.isFinite(m.percentUsed)
}

// The usage at today's midnight: `stored` while it is today's reading of this week and usage has
// not gone below it (an early reset); otherwise usage now becomes the new reading.
export const midnightFor = (stored: unknown, w: Week, now: number): Midnight => {
  const day = localDay(now)
  return isMidnight(stored) && stored.day === day && Date.parse(stored.resetsAt) === Date.parse(w.resetsAt)
    && w.percentUsed >= stored.percentUsed
    ? stored
    : { day, resetsAt: w.resetsAt, percentUsed: w.percentUsed }
}
